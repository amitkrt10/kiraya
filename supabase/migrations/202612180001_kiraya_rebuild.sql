-- Kiraya v1: a clean rental ledger and tenant portal.
-- This intentionally replaces the prior kiraya schema as requested.
drop schema if exists kiraya cascade;
create schema kiraya;
create extension if not exists pgcrypto with schema extensions;

grant usage on schema kiraya to anon, authenticated, service_role;
alter role authenticator set pgrst.db_schemas = 'public, extensions, kiraya';
notify pgrst, 'reload config';

create table kiraya.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'landlord' check (role in ('landlord', 'tenant')),
  display_name text,
  created_at timestamptz not null default now()
);

create function kiraya.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into kiraya.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;
revoke all on function kiraya.create_profile_for_user() from public, anon, authenticated;
create trigger auth_user_profile after insert on auth.users
for each row execute function kiraya.create_profile_for_user();

create function kiraya.is_landlord()
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from kiraya.profiles where id = (select auth.uid()) and role = 'landlord');
$$;
revoke all on function kiraya.is_landlord() from public, anon;
grant execute on function kiraya.is_landlord() to authenticated, service_role;

-- Keep existing Supabase Auth accounts usable as landlord logins after the schema reset.
insert into kiraya.profiles (id, display_name)
select id, coalesce(raw_user_meta_data ->> 'display_name', split_part(email, '@', 1))
from auth.users
on conflict (id) do nothing;

create table kiraya.properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  address text not null,
  city text,
  property_type text not null default 'Residential',
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table kiraya.units (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null,
  label text not null,
  bedrooms smallint not null default 1 check (bedrooms >= 0),
  status text not null default 'vacant' check (status in ('vacant', 'occupied', 'maintenance')),
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (property_id, label),
  foreign key (property_id, owner_id) references kiraya.properties(id, owner_id) on delete cascade
);

create table kiraya.tenants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table kiraya.tenant_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null,
  login_id text not null unique,
  active boolean not null default true,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, tenant_id),
  foreign key (tenant_id, owner_id) references kiraya.tenants(id, owner_id) on delete cascade
);

create table kiraya.leases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null,
  unit_id uuid not null,
  tenant_id uuid not null,
  start_date date not null,
  end_date date,
  monthly_rent numeric(12,2) not null check (monthly_rent >= 0),
  deposit_amount numeric(12,2) not null default 0 check (deposit_amount >= 0),
  billing_day smallint not null default 1 check (billing_day between 1 and 28),
  status text not null default 'active' check (status in ('active', 'ended', 'draft')),
  notes text,
  created_at timestamptz not null default now(),
  foreign key (property_id, owner_id) references kiraya.properties(id, owner_id) on delete cascade,
  foreign key (unit_id, owner_id) references kiraya.units(id, owner_id) on delete cascade,
  foreign key (tenant_id, owner_id) references kiraya.tenants(id, owner_id) on delete cascade,
  unique (id, tenant_id, owner_id)
);
create unique index one_active_lease_per_unit on kiraya.leases(unit_id) where status = 'active';

create table kiraya.rent_charges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lease_id uuid not null references kiraya.leases(id) on delete cascade,
  tenant_id uuid not null references kiraya.tenants(id) on delete cascade,
  label text not null default 'Rent',
  period_start date not null,
  period_end date not null,
  due_date date not null,
  amount numeric(12,2) not null check (amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0 and paid_amount <= amount),
  status text not null default 'due' check (status in ('due', 'paid', 'void')),
  created_at timestamptz not null default now(),
  unique (lease_id, period_start, label)
);

create table kiraya.payments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references kiraya.tenants(id) on delete cascade,
  lease_id uuid references kiraya.leases(id) on delete set null,
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'Bank transfer',
  reference text,
  notes text,
  created_at timestamptz not null default now()
);

create table kiraya.meter_readings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lease_id uuid not null references kiraya.leases(id) on delete cascade,
  reading_type text not null default 'Electricity',
  reading_value numeric(12,2) not null check (reading_value >= 0),
  reading_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table kiraya.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references kiraya.tenants(id) on delete cascade,
  lease_id uuid references kiraya.leases(id) on delete set null,
  title text not null,
  description text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table kiraya.deposit_transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references kiraya.tenants(id) on delete cascade,
  lease_id uuid not null references kiraya.leases(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('received', 'refund', 'deduction')),
  amount numeric(12,2) not null check (amount > 0),
  transaction_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table kiraya.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid references kiraya.tenants(id) on delete cascade,
  property_id uuid references kiraya.properties(id) on delete cascade,
  title text not null,
  body text,
  created_at timestamptz not null default now()
);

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

create index units_property_id_idx on kiraya.units(property_id);
create index leases_owner_status_idx on kiraya.leases(owner_id, status);
create index charges_tenant_due_idx on kiraya.rent_charges(tenant_id, due_date);
create index payments_tenant_date_idx on kiraya.payments(tenant_id, paid_on desc);
create index maintenance_owner_status_idx on kiraya.maintenance_requests(owner_id, status);
create index tenant_exits_owner_exit_date_idx on kiraya.tenant_exits(owner_id, exit_date);

create function kiraya.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger maintenance_updated_at before update on kiraya.maintenance_requests
for each row execute function kiraya.set_updated_at();

alter table kiraya.profiles enable row level security;
alter table kiraya.properties enable row level security;
alter table kiraya.units enable row level security;
alter table kiraya.tenants enable row level security;
alter table kiraya.tenant_access enable row level security;
alter table kiraya.leases enable row level security;
alter table kiraya.rent_charges enable row level security;
alter table kiraya.payments enable row level security;
alter table kiraya.meter_readings enable row level security;
alter table kiraya.maintenance_requests enable row level security;
alter table kiraya.deposit_transactions enable row level security;
alter table kiraya.notes enable row level security;
alter table kiraya.tenant_exits enable row level security;

create policy profile_read_self on kiraya.profiles for select to authenticated using (id = (select auth.uid()));
create policy property_owner_all on kiraya.properties for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy property_tenant_read on kiraya.properties for select to authenticated using (id in (
  select l.property_id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active and l.status = 'active'
));
create policy unit_owner_all on kiraya.units for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy unit_tenant_read on kiraya.units for select to authenticated using (id in (
  select l.unit_id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active and l.status = 'active'
));
create policy tenant_owner_all on kiraya.tenants for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy tenant_self_read on kiraya.tenants for select to authenticated using (id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
));
create policy access_select_owner_or_self on kiraya.tenant_access for select to authenticated using ((owner_id = (select auth.uid()) and kiraya.is_landlord()) or (user_id = (select auth.uid()) and active));
create policy lease_owner_all on kiraya.leases for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy lease_tenant_read on kiraya.leases for select to authenticated using (tenant_id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
) and status = 'active');
create policy charge_owner_all on kiraya.rent_charges for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy charge_tenant_read on kiraya.rent_charges for select to authenticated using (tenant_id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
));
create policy payment_owner_all on kiraya.payments for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy payment_tenant_read on kiraya.payments for select to authenticated using (tenant_id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
));
create policy meter_owner_all on kiraya.meter_readings for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy meter_tenant_read on kiraya.meter_readings for select to authenticated using (lease_id in (
  select l.id from kiraya.leases l join kiraya.tenant_access ta on ta.tenant_id = l.tenant_id and ta.owner_id = l.owner_id
  where ta.user_id = (select auth.uid()) and ta.active and l.status = 'active'
));
create policy maintenance_owner_all on kiraya.maintenance_requests for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy maintenance_tenant_read on kiraya.maintenance_requests for select to authenticated using (tenant_id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
));
create policy maintenance_tenant_create on kiraya.maintenance_requests for insert to authenticated with check (
  (tenant_id, owner_id) in (select ta.tenant_id, ta.owner_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active)
  and status = 'open'
);
create policy deposit_owner_all on kiraya.deposit_transactions for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy deposit_tenant_read on kiraya.deposit_transactions for select to authenticated using (tenant_id in (
  select ta.tenant_id from kiraya.tenant_access ta where ta.user_id = (select auth.uid()) and ta.active
));
create policy note_owner_all on kiraya.notes for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());
create policy tenant_exit_owner_all on kiraya.tenant_exits for all to authenticated using (owner_id = (select auth.uid()) and kiraya.is_landlord()) with check (owner_id = (select auth.uid()) and kiraya.is_landlord());

-- The portal can read its own active access link. Only the server's service key can issue or revoke links.
revoke all on kiraya.tenant_access from anon, authenticated;
grant select on kiraya.tenant_access to authenticated;
grant select on kiraya.profiles, kiraya.properties, kiraya.units, kiraya.tenants,
  kiraya.leases, kiraya.rent_charges, kiraya.payments, kiraya.meter_readings,
  kiraya.maintenance_requests, kiraya.deposit_transactions, kiraya.notes to authenticated;
grant select, insert, update, delete on kiraya.tenant_exits to authenticated;
grant insert, update, delete on kiraya.properties, kiraya.units, kiraya.tenants,
  kiraya.leases, kiraya.rent_charges, kiraya.payments, kiraya.meter_readings,
  kiraya.maintenance_requests, kiraya.deposit_transactions, kiraya.notes to authenticated;
grant all on all tables in schema kiraya to service_role;
grant usage, select on all sequences in schema kiraya to authenticated, service_role;
revoke all on all functions in schema kiraya from public, anon;
grant execute on function kiraya.set_updated_at() to service_role;
