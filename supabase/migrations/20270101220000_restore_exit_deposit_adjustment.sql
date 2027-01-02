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
  select greatest(0, coalesce((select sum(amount) from kiraya.payments where lease_id=p_lease_id and owner_id=v_owner),0)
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
  v_apply := least(v_held,v_total);
  v_left := v_apply;
  for v_charge in select id,amount,paid_amount from kiraya.rent_charges
    where lease_id=p_lease_id and status='due' order by due_date,period_start,id for update
  loop
    exit when v_left<=0;
    v_part := least(v_left,v_charge.amount-v_charge.paid_amount);
    update kiraya.rent_charges set paid_amount=paid_amount+v_part,
      status=case when paid_amount+v_part>=amount then 'paid' else 'due' end where id=v_charge.id;
    v_left := v_left-v_part;
  end loop;
  if v_apply>0 then
    insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,v_lease.tenant_id,p_lease_id,'deduction',v_apply,p_exit_date,'Applied to exit settlement');
    insert into kiraya.payments(owner_id,tenant_id,lease_id,paid_on,amount,method,notes)
    values(v_owner,v_lease.tenant_id,p_lease_id,p_exit_date,v_apply,'Security deposit','Applied to exit settlement');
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
notify pgrst, 'reload schema';


-- Restore the T2 settlement as it stood before the deposit separation.
do $$
declare
  v_exit kiraya.tenant_exits%rowtype;
  v_current jsonb;
begin
  select * into v_exit from kiraya.tenant_exits
    where lease_id='34b27a7c-92e0-4394-b3a2-bb48fd607f98' and state='closed' for update;
  if not found or v_exit.refund_paid_at is not null
    or (v_exit.settlement->>'refund_due')::numeric<>400
    or (v_exit.settlement->>'deposit_applied')::numeric<>5600 then
    raise exception 'T2 settlement changed; review before reverting';
  end if;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_exit.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_exit.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_exit.lease_id),'[]'::jsonb)
  ) into v_current;
  if v_current is distinct from v_exit.rollback_data->'after' then
    raise exception 'T2 ledger changed; review before reverting';
  end if;
  update kiraya.rent_charges set deposit_applied=0 where lease_id=v_exit.lease_id;
  update kiraya.rent_charges set paid_amount=400,status='paid'
    where lease_id=v_exit.lease_id and period_start='2027-01-01' and label='Rent'
      and amount=400 and paid_amount=0 and credit_applied=0;
  if not found then raise exception 'Expected January rent not found'; end if;
  update kiraya.deposit_transactions set amount=6000
    where lease_id=v_exit.lease_id and transaction_type='deduction'
      and notes='Applied to exit settlement' and amount=5600;
  if not found then raise exception 'Expected deposit adjustment not found'; end if;
  insert into kiraya.payments(id,owner_id,tenant_id,lease_id,paid_on,amount,method,notes)
    values('daa787c0-9c98-4544-bb96-bddcc8ec3f36',v_exit.owner_id,v_exit.tenant_id,v_exit.lease_id,
      v_exit.exit_date,6000,'Security deposit','Applied to exit settlement');
  update kiraya.tenant_exits set settlement=settlement||jsonb_build_object(
    'deposit_applied',6000,'refund_due',0,'outstanding',1000) where id=v_exit.id;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_exit.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_exit.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_exit.lease_id),'[]'::jsonb)
  ) into v_current;
  update kiraya.tenant_exits set rollback_data=jsonb_set(rollback_data,'{after}',v_current) where id=v_exit.id;
end;
$$;
notify pgrst, 'reload schema';
