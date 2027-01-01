create or replace function kiraya.update_lease_terms(
  p_lease_id uuid, p_start_date date, p_end_date date, p_monthly_rent numeric, p_notes text
) returns void language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_lease kiraya.leases%rowtype;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then
    raise exception 'Workspace access required';
  end if;
  select * into v_lease from kiraya.leases where id=p_lease_id and owner_id=v_owner and status='active' for update;
  if not found then raise exception 'Active lease not found'; end if;
  if p_start_date is null or p_monthly_rent is null or p_monthly_rent < 0 or (p_end_date is not null and p_end_date < p_start_date) then
    raise exception 'Enter valid lease dates and rent';
  end if;
  if p_start_date <> v_lease.start_date then
    if exists(select 1 from kiraya.rent_charges where lease_id=p_lease_id)
      or exists(select 1 from kiraya.meter_readings where lease_id=p_lease_id and not is_move_in) then
      raise exception 'Start date cannot change after monthly readings or bills have been recorded';
    end if;
    update kiraya.meter_readings set reading_date=p_start_date,
      billing_period=date_trunc('month',p_start_date::timestamp)::date
      where lease_id=p_lease_id and is_move_in;
  end if;
  update kiraya.leases set start_date=p_start_date, end_date=p_end_date, monthly_rent=p_monthly_rent, notes=p_notes
    where id=p_lease_id and owner_id=v_owner;
end;
$$;
revoke all on function kiraya.update_lease_terms(uuid,date,date,numeric,text) from public, anon;
grant execute on function kiraya.update_lease_terms(uuid,date,date,numeric,text) to authenticated;
notify pgrst, 'reload schema';
