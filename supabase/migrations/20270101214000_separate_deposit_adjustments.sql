alter table kiraya.rent_charges add column deposit_applied numeric(12,2) not null default 0
  check (deposit_applied>=0 and deposit_applied<=paid_amount-credit_applied);

create or replace function kiraya.apply_lease_credit(p_lease_id uuid, p_period date)
returns numeric language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_available numeric;
  v_apply numeric;
  v_total numeric := 0;
  v_charge record;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then
    raise exception 'Workspace access required';
  end if;
  perform 1 from kiraya.leases where id=p_lease_id and owner_id=v_owner for update;
  if not found then raise exception 'Lease not found'; end if;
  select greatest(0, coalesce((select sum(amount) from kiraya.payments where lease_id=p_lease_id and owner_id=v_owner and lower(method)<>'security deposit'),0)
    - coalesce((select sum(paid_amount-deposit_applied) from kiraya.rent_charges where lease_id=p_lease_id and owner_id=v_owner and status <> 'void'),0))
    into v_available;
  for v_charge in select id,amount,paid_amount from kiraya.rent_charges
    where lease_id=p_lease_id and owner_id=v_owner and period_start=p_period and status='due' and amount>paid_amount
    order by case when label='Rent' then 0 else 1 end, label, id for update
  loop
    exit when v_available <= 0;
    v_apply := least(v_available, v_charge.amount-v_charge.paid_amount);
    update kiraya.rent_charges set paid_amount=paid_amount+v_apply, credit_applied=credit_applied+v_apply,
      status=case when paid_amount+v_apply>=amount then 'paid' else 'due' end where id=v_charge.id;
    v_available := v_available-v_apply;
    v_total := v_total+v_apply;
  end loop;
  return v_total;
end;
$$;

create or replace function kiraya.calculate_and_close_lease(
  p_lease_id uuid, p_exit_date date, p_rent numeric, p_days integer,
  p_final_reading numeric, p_other_charges numeric, p_notes text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_lease kiraya.leases%rowtype;
  v_month date;
  v_previous numeric;
  v_rate numeric;
  v_billed numeric;
  v_rent numeric;
  v_reduction numeric;
  v_electric numeric;
  v_due numeric;
  v_held numeric;
  v_total numeric;
  v_credit numeric := 0;
  v_period record;
  v_apply numeric;
  v_left numeric;
  v_part numeric;
  v_charge record;
  v_result jsonb;
  v_exit_id uuid;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then raise exception 'Workspace access required'; end if;
  select * into v_lease from kiraya.leases where id=p_lease_id and owner_id=v_owner and status='active' for update;
  if not found then raise exception 'Active lease not found'; end if;
  select id into v_exit_id from kiraya.tenant_exits
    where lease_id=p_lease_id and owner_id=v_owner and state='draft' for update;
  if not found then raise exception 'Save a draft settlement first'; end if;
  if p_exit_date is null or p_exit_date < v_lease.start_date or p_rent is null or p_rent < 0
    or p_days is null or p_days < 1 or p_days > 31 or p_final_reading is null or p_final_reading < 0
    or p_other_charges is null or p_other_charges < 0 then raise exception 'Enter valid exit details'; end if;
  v_month := date_trunc('month',p_exit_date::timestamp)::date;
  if exists(select 1 from kiraya.rent_charges where lease_id=p_lease_id and status<>'void' and period_start>v_month) then
    raise exception 'Resolve bills after the exit month before closing this lease';
  end if;
  select reading_value into v_previous from kiraya.meter_readings
    where lease_id=p_lease_id and reading_type='Electricity' and reading_date<=p_exit_date
    order by reading_date desc,created_at desc limit 1;
  if v_previous is null or p_final_reading < v_previous then raise exception 'Final reading must be at least the latest recorded reading'; end if;
  select electricity_rate into v_rate from kiraya.units where id=v_lease.unit_id;
  v_rate := coalesce(v_rate,0);
  select coalesce(sum(amount),0) into v_billed from kiraya.rent_charges
    where lease_id=p_lease_id and period_start=v_month and label='Rent' and status<>'void';
  v_rent := greatest(0,round(p_rent,2)-v_billed);
  v_reduction := greatest(0,v_billed-round(p_rent,2));
  if v_reduction>0 then
    update kiraya.rent_charges set amount=round(p_rent,2),
      paid_amount=least(paid_amount,round(p_rent,2)),
      credit_applied=least(credit_applied,paid_amount,round(p_rent,2)),
      deposit_applied=least(deposit_applied,greatest(0,round(p_rent,2)-credit_applied)),
      status=case when paid_amount>=round(p_rent,2) then 'paid' else 'due' end
      where lease_id=p_lease_id and period_start=v_month and label='Rent' and status<>'void';
  end if;
  v_electric := round((p_final_reading-v_previous)*v_rate,2);
  select coalesce(sum(greatest(0,amount-paid_amount)),0) into v_due from kiraya.rent_charges
    where lease_id=p_lease_id and status='due';
  select greatest(0,coalesce(sum(case when transaction_type='received' then amount else -amount end),0))
    into v_held from kiraya.deposit_transactions where lease_id=p_lease_id;
  v_total := v_due+v_rent+v_electric+round(p_other_charges,2);
  if not exists(select 1 from kiraya.rent_charges where lease_id=p_lease_id and period_start=v_month and label='Rent' and status<>'void') then
    insert into kiraya.rent_charges(owner_id,lease_id,tenant_id,label,period_start,period_end,due_date,amount,status)
    values(v_owner,p_lease_id,v_lease.tenant_id,'Rent',v_month,p_exit_date,p_exit_date,v_rent,
      case when v_rent=0 then 'paid' else 'due' end);
  elsif v_rent>0 then
    insert into kiraya.rent_charges(owner_id,lease_id,tenant_id,label,period_start,period_end,due_date,amount)
    values(v_owner,p_lease_id,v_lease.tenant_id,'Exit rent',v_month,p_exit_date,p_exit_date,v_rent);
  end if;
  if v_electric>0 then
    insert into kiraya.rent_charges(owner_id,lease_id,tenant_id,label,period_start,period_end,due_date,amount)
    values(v_owner,p_lease_id,v_lease.tenant_id,'Exit electricity',v_month,p_exit_date,p_exit_date,v_electric);
  end if;
  if p_other_charges>0 then
    insert into kiraya.rent_charges(owner_id,lease_id,tenant_id,label,period_start,period_end,due_date,amount)
    values(v_owner,p_lease_id,v_lease.tenant_id,'Exit deductions',v_month,p_exit_date,p_exit_date,round(p_other_charges,2));
  end if;
  for v_period in select distinct period_start from kiraya.rent_charges
    where lease_id=p_lease_id and status='due' order by period_start
  loop
    v_credit := v_credit + kiraya.apply_lease_credit(p_lease_id,v_period.period_start);
  end loop;
  v_total := greatest(0,v_total-v_credit);
  select least(v_held,coalesce(sum(amount-paid_amount),0)) into v_apply
    from kiraya.rent_charges where lease_id=p_lease_id and status='due'
      and not (period_start=v_month and label in ('Rent','Exit rent'));
  v_left := v_apply;
  for v_charge in select id,amount,paid_amount from kiraya.rent_charges
    where lease_id=p_lease_id and status='due' and not (period_start=v_month and label in ('Rent','Exit rent')) order by due_date,period_start,id for update
  loop
    exit when v_left<=0;
    v_part := least(v_left,v_charge.amount-v_charge.paid_amount);
    update kiraya.rent_charges set paid_amount=paid_amount+v_part,deposit_applied=deposit_applied+v_part,
      status=case when paid_amount+v_part>=amount then 'paid' else 'due' end where id=v_charge.id;
    v_left := v_left-v_part;
  end loop;
  if v_apply>0 then
    insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,v_lease.tenant_id,p_lease_id,'deduction',v_apply,p_exit_date,'Applied to exit settlement');
  end if;
  v_result := jsonb_build_object('exit_date',p_exit_date,'days',p_days,'rent',round(p_rent,2),
    'rent_already_billed',v_billed,'rent_reduction',v_reduction,'rent_added',v_rent,'previous_due',v_due,'previous_reading',v_previous,
    'final_reading',p_final_reading,'electricity_rate',v_rate,'electricity',v_electric,
    'other_charges',round(p_other_charges,2),'advance_credit',v_credit,'deposit_held',v_held,'deposit_applied',v_apply,
    'refund_due',v_held-v_apply,'outstanding',v_total-v_apply,'notes',p_notes);
  update kiraya.tenant_exits set exit_date=p_exit_date,notes=p_notes,settlement=v_result,state='closed'
    where id=v_exit_id and owner_id=v_owner;
  update kiraya.leases set status='ended',end_date=p_exit_date where id=p_lease_id and owner_id=v_owner;
  update kiraya.units set status='vacant' where id=v_lease.unit_id and owner_id=v_owner;
  return v_result;
end;
$$;
revoke all on function kiraya.calculate_and_close_lease(uuid,date,numeric,integer,numeric,numeric,text) from public, anon;
grant execute on function kiraya.calculate_and_close_lease(uuid,date,numeric,integer,numeric,numeric,text) to authenticated;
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
  select coalesce(sum(case when transaction_type='received' then amount else -amount end),0) into v_held
    from kiraya.deposit_transactions where lease_id=v_exit.lease_id;
  if v_held<v_refund then raise exception 'Deposit balance changed. Review the deposit ledger before refunding.'; end if;
  insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,v_exit.tenant_id,v_exit.lease_id,'refund',v_refund,(now() at time zone 'Asia/Kolkata')::date,'Exit settlement refund');
  update kiraya.tenant_exits set refund_paid_at=now() where id=p_id;
end;
$$;

notify pgrst, 'reload schema';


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
  if not ((v_exit.rollback_data->'after'->'charges'->0) ? 'deposit_applied') then
    v_current := jsonb_set(v_current,'{charges}',coalesce((select jsonb_agg(x-'deposit_applied' order by x->>'id')
      from jsonb_array_elements(v_current->'charges') x),'[]'::jsonb));
  end if;
  if v_current is distinct from v_exit.rollback_data->'after' then
    raise exception 'Balances changed after closing. Resolve subsequent entries before reopening.';
  end if;
  v_before := v_exit.rollback_data->'before';
  delete from kiraya.rent_charges c where c.lease_id=v_lease.id
    and not exists(select 1 from jsonb_array_elements(v_before->'charges') x where x->>'id'=c.id::text);
  update kiraya.rent_charges c set amount=b.amount,paid_amount=b.paid_amount,credit_applied=b.credit_applied,deposit_applied=coalesce(b.deposit_applied,0),status=b.status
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


-- Correct the identified exit settlement using its saved before/after ledger.
do $$
declare
  v_exit kiraya.tenant_exits%rowtype;
  v_payment kiraya.payments%rowtype;
  v_current jsonb;
  v_row jsonb;
  v_prior jsonb;
  v_delta numeric;
  v_unapply numeric := 0;
  v_month date;
begin
  select * into v_exit from kiraya.tenant_exits
    where lease_id='34b27a7c-92e0-4394-b3a2-bb48fd607f98' and state='closed' for update;
  if not found or v_exit.rollback_data is null or v_exit.refund_paid_at is not null then
    raise exception 'Review the T2 settlement before correcting it';
  end if;
  select * into v_payment from kiraya.payments where id='daa787c0-9c98-4544-bb96-bddcc8ec3f36'
    and lease_id=v_exit.lease_id and method='Security deposit' and notes='Applied to exit settlement' and amount=6000;
  if not found then raise exception 'Expected deposit adjustment not found'; end if;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c)-'deposit_applied' order by c.id) from kiraya.rent_charges c where c.lease_id=v_exit.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_exit.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_exit.lease_id),'[]'::jsonb)
  ) into v_current;
  if v_current is distinct from v_exit.rollback_data->'after' then
    raise exception 'T2 ledger changed after settlement; review before correcting';
  end if;
  v_month := date_trunc('month',v_exit.exit_date::timestamp)::date;
  for v_row in select value from jsonb_array_elements(v_exit.rollback_data->'after'->'charges') loop
    select value into v_prior from jsonb_array_elements(v_exit.rollback_data->'before'->'charges')
      where value->>'id'=v_row->>'id';
    v_delta := greatest(0,coalesce((v_row->>'paid_amount')::numeric,0)-coalesce((v_prior->>'paid_amount')::numeric,0)
      -coalesce((v_row->>'credit_applied')::numeric,0)+coalesce((v_prior->>'credit_applied')::numeric,0));
    if v_delta>0 then
      if (v_row->>'period_start')::date=v_month and v_row->>'label' in ('Rent','Exit rent') then
        update kiraya.rent_charges set paid_amount=paid_amount-v_delta,status='due' where id=(v_row->>'id')::uuid;
        v_unapply := v_unapply+v_delta;
      else
        update kiraya.rent_charges set deposit_applied=v_delta where id=(v_row->>'id')::uuid;
      end if;
    end if;
  end loop;
  if v_unapply<=0 then raise exception 'No exit-month rent allocation found'; end if;
  delete from kiraya.payments where id=v_payment.id;
  update kiraya.deposit_transactions set amount=amount-v_unapply
    where lease_id=v_exit.lease_id and transaction_type='deduction' and notes='Applied to exit settlement' and amount>v_unapply;
  if not found then raise exception 'Deposit deduction not found'; end if;
  update kiraya.tenant_exits set settlement=settlement||jsonb_build_object(
    'deposit_applied',(settlement->>'deposit_applied')::numeric-v_unapply,
    'refund_due',(settlement->>'refund_due')::numeric+v_unapply,
    'outstanding',(settlement->>'outstanding')::numeric+v_unapply)
    where id=v_exit.id;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_exit.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_exit.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_exit.lease_id),'[]'::jsonb)
  ) into v_current;
  update kiraya.tenant_exits set rollback_data=jsonb_set(rollback_data,'{after}',v_current) where id=v_exit.id;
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
  select coalesce(sum(case when transaction_type='received' then amount else -amount end),0) into v_held
    from kiraya.deposit_transactions where lease_id=v_exit.lease_id;
  if v_held<v_refund then raise exception 'Deposit balance changed. Review the deposit ledger before refunding.'; end if;
  insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,v_exit.tenant_id,v_exit.lease_id,'refund',v_refund,(now() at time zone 'Asia/Kolkata')::date,'Exit settlement refund');
  update kiraya.tenant_exits set refund_paid_at=now() where id=p_id;
end;
$$;

notify pgrst, 'reload schema';
