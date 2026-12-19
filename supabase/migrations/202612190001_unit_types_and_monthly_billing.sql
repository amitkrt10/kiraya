alter table kiraya.units
  add column unit_type text not null default '1BHK',
  add column electricity_rate numeric(12,2) not null default 0 check (electricity_rate >= 0),
  add column monthly_maintenance numeric(12,2) not null default 0 check (monthly_maintenance >= 0);

alter table kiraya.leases
  add column deposit_months smallint check (deposit_months is null or deposit_months between 1 and 3),
  alter column billing_day set default 6;

update kiraya.leases set billing_day = 6 where billing_day <> 6;
update kiraya.rent_charges
set due_date = make_date(extract(year from due_date)::integer, extract(month from due_date)::integer, 6)
where due_date is not null;

alter table kiraya.meter_readings
  add column billing_period date,
  add column is_move_in boolean not null default false;

update kiraya.meter_readings
set billing_period = date_trunc('month', reading_date::timestamp)::date;

alter table kiraya.meter_readings
  alter column billing_period set not null;

create unique index meter_readings_lease_type_period_kind_uidx
  on kiraya.meter_readings(lease_id, reading_type, billing_period, is_move_in);

create or replace function kiraya.start_lease(
  p_unit_id uuid,
  p_tenant_id uuid,
  p_start_date date,
  p_end_date date,
  p_monthly_rent numeric,
  p_deposit_months smallint,
  p_move_in_reading numeric
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_property_id uuid;
  v_lease_id uuid;
begin
  if (select auth.uid()) is null or not kiraya.is_landlord() then
    raise exception 'Landlord access required';
  end if;
  v_owner_id := kiraya.current_owner_id();
  if v_owner_id is null or not kiraya.can_manage_owner(v_owner_id) then
    raise exception 'Workspace access required';
  end if;
  if p_monthly_rent < 0 or p_deposit_months not between 1 and 3 or p_move_in_reading < 0 then
    raise exception 'Rent, deposit months, or meter reading is invalid';
  end if;
  select u.property_id into v_property_id
  from kiraya.units u
  where u.id = p_unit_id and u.owner_id = v_owner_id and u.status = 'vacant';
  if v_property_id is null then raise exception 'Choose a vacant unit'; end if;
  if not exists (select 1 from kiraya.tenants t where t.id = p_tenant_id and t.owner_id = v_owner_id) then
    raise exception 'Choose a tenant in this workspace';
  end if;

  insert into kiraya.leases(owner_id, property_id, unit_id, tenant_id, start_date, end_date,
    monthly_rent, deposit_amount, deposit_months, billing_day, status)
  values (v_owner_id, v_property_id, p_unit_id, p_tenant_id, p_start_date, p_end_date,
    p_monthly_rent, p_monthly_rent * p_deposit_months, p_deposit_months, 6, 'active')
  returning id into v_lease_id;

  update kiraya.units set status = 'occupied' where id = p_unit_id and owner_id = v_owner_id;

  insert into kiraya.deposit_transactions(owner_id, tenant_id, lease_id, transaction_type, amount, transaction_date, notes)
  values (v_owner_id, p_tenant_id, v_lease_id, 'received', p_monthly_rent * p_deposit_months,
    p_start_date, 'Security deposit received before handover (' || p_deposit_months || ' months)');

  insert into kiraya.meter_readings(owner_id, lease_id, reading_type, reading_value, reading_date,
    billing_period, is_move_in, notes)
  values (v_owner_id, v_lease_id, 'Electricity', p_move_in_reading, p_start_date,
    date_trunc('month', p_start_date::timestamp)::date, true, 'Move-in meter baseline');

  return v_lease_id;
end;
$$;

revoke all on function kiraya.start_lease(uuid, uuid, date, date, numeric, smallint, numeric) from public, anon;
grant execute on function kiraya.start_lease(uuid, uuid, date, date, numeric, smallint, numeric) to authenticated;

create or replace function kiraya.generate_monthly_bills(
  p_billing_month date,
  p_full_month_lease_ids uuid[] default '{}'::uuid[]
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_owner_id uuid;
  v_period_end date;
  v_reading_date date;
  v_lease record;
  v_current numeric;
  v_current_date date;
  v_previous numeric;
  v_usage numeric;
  v_days integer;
  v_partial boolean;
  v_rent numeric;
  v_maintenance numeric;
  v_electricity numeric;
  v_count integer := 0;
begin
  if (select auth.uid()) is null or not kiraya.is_landlord() then
    raise exception 'Landlord access required';
  end if;
  v_owner_id := kiraya.current_owner_id();
  if v_owner_id is null or not kiraya.can_manage_owner(v_owner_id) then
    raise exception 'Workspace access required';
  end if;
  if p_billing_month <> date_trunc('month', p_billing_month::timestamp)::date then
    raise exception 'Choose a billing month';
  end if;
  v_period_end := (p_billing_month + interval '1 month - 1 day')::date;
  v_reading_date := (p_billing_month + interval '1 month')::date;

  for v_lease in
    select l.*, u.electricity_rate, u.monthly_maintenance
    from kiraya.leases l
    join kiraya.units u on u.id = l.unit_id and u.owner_id = l.owner_id
    where l.owner_id = v_owner_id
      and l.status in ('active', 'ended')
      and l.start_date <= v_period_end
      and (l.end_date is null or l.end_date >= p_billing_month)
  loop
    if exists (select 1 from kiraya.rent_charges c where c.lease_id = v_lease.id and c.period_start = p_billing_month) then
      raise exception 'Bills already exist for unit % in %', v_lease.unit_id, p_billing_month;
    end if;
    v_reading_date := case
      when v_lease.end_date is not null and v_lease.end_date <= v_period_end then v_lease.end_date
      else (p_billing_month + interval '1 month')::date
    end;
    select mr.reading_value, mr.reading_date into v_current, v_current_date
    from kiraya.meter_readings mr
    where mr.lease_id = v_lease.id and mr.reading_type = 'Electricity'
      and mr.billing_period = p_billing_month and not mr.is_move_in;
    if v_current is null then
      raise exception 'Record the first-of-month electricity reading for every occupied unit before billing';
    end if;
    if v_current_date <> v_reading_date then
      raise exception 'Record the closing electricity reading for unit % on %', v_lease.unit_id, v_reading_date;
    end if;
    select mr.reading_value into v_previous
    from kiraya.meter_readings mr
    where mr.lease_id = v_lease.id and mr.reading_type = 'Electricity'
      and mr.reading_date < v_current_date
    order by mr.reading_date desc, mr.is_move_in asc
    limit 1;
    if v_previous is null then
      raise exception 'Add a starting electricity reading before generating bills';
    end if;
    if v_current < v_previous then
      raise exception 'Current electricity reading cannot be less than the previous reading for unit %', v_lease.unit_id;
    end if;

    v_days := least(coalesce(v_lease.end_date, v_period_end), v_period_end)
      - greatest(v_lease.start_date, p_billing_month) + 1;
    v_partial := v_lease.start_date > p_billing_month or
      (v_lease.end_date is not null and v_lease.end_date < v_period_end);
    if v_partial and not (v_lease.id = any(coalesce(p_full_month_lease_ids, '{}'::uuid[]))) then
      v_rent := round(v_lease.monthly_rent * v_days / 30.0, 2);
      v_maintenance := round(v_lease.monthly_maintenance * v_days / 30.0, 2);
    else
      v_rent := v_lease.monthly_rent;
      v_maintenance := v_lease.monthly_maintenance;
    end if;
    v_usage := v_current - v_previous;
    v_electricity := round(v_usage * v_lease.electricity_rate, 2);

    insert into kiraya.rent_charges(owner_id, lease_id, tenant_id, label, period_start, period_end, due_date, amount)
    values (v_owner_id, v_lease.id, v_lease.tenant_id, 'Rent', p_billing_month, v_period_end,
      (p_billing_month + interval '1 month + 5 days')::date, v_rent);
    v_count := v_count + 1;
    if v_maintenance > 0 then
      insert into kiraya.rent_charges(owner_id, lease_id, tenant_id, label, period_start, period_end, due_date, amount)
      values (v_owner_id, v_lease.id, v_lease.tenant_id, 'Maintenance', p_billing_month, v_period_end,
        (p_billing_month + interval '1 month + 5 days')::date, v_maintenance);
      v_count := v_count + 1;
    end if;
    if v_electricity > 0 then
      insert into kiraya.rent_charges(owner_id, lease_id, tenant_id, label, period_start, period_end, due_date, amount)
      values (v_owner_id, v_lease.id, v_lease.tenant_id, 'Electricity', p_billing_month, v_period_end,
        (p_billing_month + interval '1 month + 5 days')::date, v_electricity);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function kiraya.generate_monthly_bills(date, uuid[]) from public, anon;
grant execute on function kiraya.generate_monthly_bills(date, uuid[]) to authenticated;

notify pgrst, 'reload schema';
