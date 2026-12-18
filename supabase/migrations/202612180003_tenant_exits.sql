alter table kiraya.leases add constraint leases_id_tenant_owner_uk unique (id, tenant_id, owner_id);

create table kiraya.tenant_exits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null,
  lease_id uuid not null,
  exit_date date not null,
  notes text,
  created_at timestamptz not null default now(),
  unique (lease_id),
  foreign key (tenant_id, owner_id) references kiraya.tenants(id, owner_id) on delete cascade,
  foreign key (lease_id, tenant_id, owner_id) references kiraya.leases(id, tenant_id, owner_id) on delete cascade
);
alter table kiraya.tenant_exits enable row level security;
create policy tenant_exit_owner_all on kiraya.tenant_exits for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
grant select, insert, update, delete on kiraya.tenant_exits to authenticated;
grant all on kiraya.tenant_exits to service_role;
create index tenant_exits_owner_exit_date_idx on kiraya.tenant_exits(owner_id, exit_date);

drop policy lease_tenant_read on kiraya.leases;
create policy lease_tenant_read on kiraya.leases for select to authenticated using (
  tenant_id in (select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active)
);
drop policy property_tenant_read on kiraya.properties;
create policy property_tenant_read on kiraya.properties for select to authenticated using (id in (
  select l.property_id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active
));
drop policy unit_tenant_read on kiraya.units;
create policy unit_tenant_read on kiraya.units for select to authenticated using (id in (
  select l.unit_id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active
));
drop policy meter_tenant_read on kiraya.meter_readings;
create policy meter_tenant_read on kiraya.meter_readings for select to authenticated using (lease_id in (
  select l.id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active
));

create function kiraya.close_lease(p_lease_id uuid, p_exit_date date, p_notes text default null)
returns uuid language plpgsql set search_path = '' as $$
declare v_exit_id uuid;
begin
  if not kiraya.is_landlord() then raise exception 'Landlord access required'; end if;
  insert into kiraya.tenant_exits (owner_id, tenant_id, lease_id, exit_date, notes)
  select l.owner_id, l.tenant_id, l.id, p_exit_date, p_notes
  from kiraya.leases l where l.id = p_lease_id and l.owner_id = (select auth.uid()) and l.status = 'active'
  returning id into v_exit_id;
  if v_exit_id is null then raise exception 'Active lease not found'; end if;
  update kiraya.leases set status = 'ended', end_date = p_exit_date where id = p_lease_id and owner_id = (select auth.uid());
  update kiraya.units set status = 'vacant' where id = (select unit_id from kiraya.leases where id = p_lease_id) and owner_id = (select auth.uid());
  return v_exit_id;
end;
$$;
revoke all on function kiraya.close_lease(uuid, date, text) from public, anon;
grant execute on function kiraya.close_lease(uuid, date, text) to authenticated;
