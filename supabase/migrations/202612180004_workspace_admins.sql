-- Workspace admins share the original landlord's portfolio. Only the owner can invite or revoke admins.
create table kiraya.workspace_admins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'revoked')),
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  unique (owner_id, email)
);
create unique index workspace_admins_active_user_idx on kiraya.workspace_admins(user_id)
  where user_id is not null and status = 'active';
create index workspace_admins_owner_id_idx on kiraya.workspace_admins(owner_id);
create index workspace_admins_email_idx on kiraya.workspace_admins(email);

alter table kiraya.workspace_admins enable row level security;
create policy workspace_admin_owner_manage on kiraya.workspace_admins for all to authenticated
  using (owner_id = (select auth.uid()) and kiraya.is_landlord())
  with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy workspace_admin_self_read on kiraya.workspace_admins for select to authenticated
  using (user_id = (select auth.uid()) and status = 'active');
grant select, insert, update, delete on kiraya.workspace_admins to authenticated;
grant all on kiraya.workspace_admins to service_role;

create or replace function kiraya.current_owner_id()
returns uuid language sql stable set search_path = '' as $$
  select coalesce(
    (select wa.owner_id from kiraya.workspace_admins wa
     where wa.user_id = (select auth.uid()) and wa.status = 'active' limit 1),
    (select auth.uid())
  );
$$;

create or replace function kiraya.can_manage_owner(p_owner_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from kiraya.profiles p
    where p.id = (select auth.uid()) and p.role = 'landlord'
  ) and (
    exists (
      select 1 from kiraya.workspace_admins wa
      where wa.owner_id = p_owner_id and wa.user_id = (select auth.uid()) and wa.status = 'active'
    ) or (
      p_owner_id = (select auth.uid())
      and not exists (
        select 1 from kiraya.workspace_admins wa
        where wa.user_id = (select auth.uid()) and wa.status = 'active'
      )
    )
  );
$$;
revoke all on function kiraya.current_owner_id() from public, anon;
revoke all on function kiraya.can_manage_owner(uuid) from public, anon;
grant execute on function kiraya.current_owner_id() to authenticated, service_role;
grant execute on function kiraya.can_manage_owner(uuid) to authenticated, service_role;

drop policy property_owner_all on kiraya.properties;
create policy property_owner_all on kiraya.properties for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy unit_owner_all on kiraya.units;
create policy unit_owner_all on kiraya.units for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy tenant_owner_all on kiraya.tenants;
create policy tenant_owner_all on kiraya.tenants for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy access_select_owner_or_self on kiraya.tenant_access;
create policy access_select_owner_or_self on kiraya.tenant_access for select to authenticated
  using (kiraya.can_manage_owner(owner_id) or (user_id = (select auth.uid()) and active));
drop policy lease_owner_all on kiraya.leases;
create policy lease_owner_all on kiraya.leases for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy charge_owner_all on kiraya.rent_charges;
create policy charge_owner_all on kiraya.rent_charges for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy payment_owner_all on kiraya.payments;
create policy payment_owner_all on kiraya.payments for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy meter_owner_all on kiraya.meter_readings;
create policy meter_owner_all on kiraya.meter_readings for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy maintenance_owner_all on kiraya.maintenance_requests;
create policy maintenance_owner_all on kiraya.maintenance_requests for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy deposit_owner_all on kiraya.deposit_transactions;
create policy deposit_owner_all on kiraya.deposit_transactions for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy note_owner_all on kiraya.notes;
create policy note_owner_all on kiraya.notes for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));
drop policy tenant_exit_owner_all on kiraya.tenant_exits;
create policy tenant_exit_owner_all on kiraya.tenant_exits for all to authenticated
  using (kiraya.can_manage_owner(owner_id)) with check (kiraya.can_manage_owner(owner_id));

create or replace function kiraya.close_lease(p_lease_id uuid, p_exit_date date, p_notes text default null)
returns uuid language plpgsql set search_path = '' as $$
declare v_exit_id uuid;
begin
  if not kiraya.is_landlord() then raise exception 'Landlord access required'; end if;
  insert into kiraya.tenant_exits (owner_id, tenant_id, lease_id, exit_date, notes)
  select l.owner_id, l.tenant_id, l.id, p_exit_date, p_notes
  from kiraya.leases l where l.id = p_lease_id and kiraya.can_manage_owner(l.owner_id) and l.status = 'active'
  returning id into v_exit_id;
  if v_exit_id is null then raise exception 'Active lease not found'; end if;
  update kiraya.leases set status = 'ended', end_date = p_exit_date where id = p_lease_id and kiraya.can_manage_owner(owner_id);
  update kiraya.units set status = 'vacant' where id = (select unit_id from kiraya.leases where id = p_lease_id) and kiraya.can_manage_owner(owner_id);
  return v_exit_id;
end;
$$;

notify pgrst, 'reload schema';
