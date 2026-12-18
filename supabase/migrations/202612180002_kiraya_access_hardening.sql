-- Keep tenant accounts read-only outside the tenant portal, including through direct API calls.
create or replace function kiraya.is_landlord()
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from kiraya.profiles where id = (select auth.uid()) and role = 'landlord');
$$;
revoke all on function kiraya.is_landlord() from public, anon;
grant execute on function kiraya.is_landlord() to authenticated, service_role;
alter function kiraya.set_updated_at() set search_path = '';

drop policy property_owner_all on kiraya.properties;
create policy property_owner_all on kiraya.properties for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy unit_owner_all on kiraya.units;
create policy unit_owner_all on kiraya.units for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy tenant_owner_all on kiraya.tenants;
create policy tenant_owner_all on kiraya.tenants for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy access_select_owner_or_self on kiraya.tenant_access;
create policy access_select_owner_or_self on kiraya.tenant_access for select to authenticated
  using ((owner_id = (select auth.uid()) and kiraya.is_landlord()) or (user_id = (select auth.uid()) and active));
drop policy lease_owner_all on kiraya.leases;
create policy lease_owner_all on kiraya.leases for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy charge_owner_all on kiraya.rent_charges;
create policy charge_owner_all on kiraya.rent_charges for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy payment_owner_all on kiraya.payments;
create policy payment_owner_all on kiraya.payments for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy meter_owner_all on kiraya.meter_readings;
create policy meter_owner_all on kiraya.meter_readings for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy maintenance_owner_all on kiraya.maintenance_requests;
create policy maintenance_owner_all on kiraya.maintenance_requests for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy deposit_owner_all on kiraya.deposit_transactions;
create policy deposit_owner_all on kiraya.deposit_transactions for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
drop policy note_owner_all on kiraya.notes;
create policy note_owner_all on kiraya.notes for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());

create index properties_owner_id_idx on kiraya.properties(owner_id);
create index units_property_owner_idx on kiraya.units(property_id, owner_id);
create index units_owner_id_idx on kiraya.units(owner_id);
create index tenants_owner_id_idx on kiraya.tenants(owner_id);
create index tenant_access_owner_id_idx on kiraya.tenant_access(owner_id);
create index tenant_access_tenant_owner_idx on kiraya.tenant_access(tenant_id, owner_id);
create index leases_property_owner_idx on kiraya.leases(property_id, owner_id);
create index leases_unit_owner_idx on kiraya.leases(unit_id, owner_id);
create index leases_tenant_owner_idx on kiraya.leases(tenant_id, owner_id);
create index leases_tenant_id_idx on kiraya.leases(tenant_id);
create index rent_charges_owner_id_idx on kiraya.rent_charges(owner_id);
create index payments_owner_id_idx on kiraya.payments(owner_id);
create index payments_lease_id_idx on kiraya.payments(lease_id);
create index meter_readings_owner_id_idx on kiraya.meter_readings(owner_id);
create index meter_readings_lease_id_idx on kiraya.meter_readings(lease_id);
create index maintenance_tenant_id_idx on kiraya.maintenance_requests(tenant_id);
create index maintenance_lease_id_idx on kiraya.maintenance_requests(lease_id);
create index deposits_owner_id_idx on kiraya.deposit_transactions(owner_id);
create index deposits_tenant_id_idx on kiraya.deposit_transactions(tenant_id);
create index deposits_lease_id_idx on kiraya.deposit_transactions(lease_id);
create index notes_tenant_id_idx on kiraya.notes(tenant_id);
create index notes_property_id_idx on kiraya.notes(property_id);
