create or replace function kiraya.start_lease_with_deposit(
  p_unit_id uuid, p_tenant_id uuid, p_start_date date, p_end_date date,
  p_monthly_rent numeric, p_deposit_amount numeric, p_initial_received numeric,
  p_move_in_reading numeric
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_property uuid;
  v_lease uuid;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then
    raise exception 'Workspace access required';
  end if;
  if p_monthly_rent is null or p_monthly_rent < 0 or p_deposit_amount is null or p_deposit_amount < 0
    or p_initial_received is null or p_initial_received < 0 or p_initial_received > p_deposit_amount
    or p_move_in_reading is null or p_move_in_reading < 0 or p_start_date is null
    or (p_end_date is not null and p_end_date < p_start_date) then
    raise exception 'Enter valid lease, deposit and meter details';
  end if;
  select property_id into v_property from kiraya.units
    where id=p_unit_id and owner_id=v_owner and status='vacant' for update;
  if not found then raise exception 'Choose a vacant unit'; end if;
  if not exists(select 1 from kiraya.tenants where id=p_tenant_id and owner_id=v_owner) then
    raise exception 'Choose a tenant in this workspace';
  end if;
  insert into kiraya.leases(owner_id,property_id,unit_id,tenant_id,start_date,end_date,
    monthly_rent,deposit_amount,deposit_months,billing_day,status)
  values(v_owner,v_property,p_unit_id,p_tenant_id,p_start_date,p_end_date,
    p_monthly_rent,p_deposit_amount,null,6,'active') returning id into v_lease;
  update kiraya.units set status='occupied' where id=p_unit_id and owner_id=v_owner;
  if p_initial_received > 0 then
    insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,p_tenant_id,v_lease,'received',p_initial_received,p_start_date,'Initial security deposit installment');
  end if;
  insert into kiraya.meter_readings(owner_id,lease_id,reading_type,reading_value,reading_date,billing_period,is_move_in,notes)
  values(v_owner,v_lease,'Electricity',p_move_in_reading,p_start_date,date_trunc('month',p_start_date::timestamp)::date,true,'Move-in meter baseline');
  return v_lease;
end;
$$;

create or replace function kiraya.update_lease_with_deposit(
  p_lease_id uuid, p_start_date date, p_end_date date, p_monthly_rent numeric,
  p_deposit_amount numeric, p_notes text
) returns void language plpgsql set search_path = '' as $$
declare v_owner uuid := kiraya.current_owner_id();
begin
  if p_deposit_amount is null or p_deposit_amount < 0 then raise exception 'Enter a valid deposit amount'; end if;
  perform kiraya.update_lease_terms(p_lease_id,p_start_date,p_end_date,p_monthly_rent,p_notes);
  update kiraya.leases set deposit_amount=p_deposit_amount, deposit_months=null
    where id=p_lease_id and owner_id=v_owner;
end;
$$;

revoke all on function kiraya.start_lease_with_deposit(uuid,uuid,date,date,numeric,numeric,numeric,numeric) from public, anon;
grant execute on function kiraya.start_lease_with_deposit(uuid,uuid,date,date,numeric,numeric,numeric,numeric) to authenticated;
revoke all on function kiraya.update_lease_with_deposit(uuid,date,date,numeric,numeric,text) from public, anon;
grant execute on function kiraya.update_lease_with_deposit(uuid,date,date,numeric,numeric,text) to authenticated;
notify pgrst, 'reload schema';
