create or replace function kiraya.generate_property_monthly_bills(
  p_property_id uuid,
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
  if p_property_id is null then
    raise exception 'Choose a property';
  end if;
  if p_billing_month >= date_trunc('month', current_date)::date then
    raise exception 'Billing is available after the month ends';
  end if;
  v_period_end := (p_billing_month + interval '1 month - 1 day')::date;
  v_reading_date := (p_billing_month + interval '1 month')::date;

  for v_lease in
    select l.*, u.electricity_rate, u.monthly_maintenance
    from kiraya.leases l
    join kiraya.units u on u.id = l.unit_id and u.owner_id = l.owner_id
    where l.owner_id = v_owner_id
      and l.property_id = p_property_id
      and l.status in ('active', 'ended')
      and l.start_date <= v_period_end
      and (l.end_date is null or l.end_date >= p_billing_month)
  loop
    if exists (select 1 from kiraya.rent_charges c where c.lease_id = v_lease.id and c.period_start = p_billing_month and c.label = 'Rent' and c.status <> 'void') then
      perform kiraya.apply_lease_credit(v_lease.id, p_billing_month);
      continue;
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
      and ((v_lease.start_date >= p_billing_month and mr.is_move_in and mr.reading_date = v_lease.start_date)
        or (v_lease.start_date < p_billing_month and not mr.is_move_in and mr.reading_date = p_billing_month))
    order by mr.reading_date desc
    limit 1;
    if v_previous is null then
      raise exception 'The previous month closing reading is missing for unit %', v_lease.unit_id;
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
        (p_billing_month + interval '1 month + 5 days')::date, v_maintenance)
      on conflict (lease_id, period_start, label) do nothing;
      v_count := v_count + 1;
    end if;
    if v_electricity > 0 then
      insert into kiraya.rent_charges(owner_id, lease_id, tenant_id, label, period_start, period_end, due_date, amount)
      values (v_owner_id, v_lease.id, v_lease.tenant_id, 'Electricity', p_billing_month, v_period_end,
        (p_billing_month + interval '1 month + 5 days')::date, v_electricity)
      on conflict (lease_id, period_start, label) do nothing;
      v_count := v_count + 1;
    end if;
    perform kiraya.apply_lease_credit(v_lease.id, p_billing_month);
  end loop;
  return v_count;
end;
$$;

notify pgrst, 'reload schema';
