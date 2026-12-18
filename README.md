# Kiraya

Kiraya is a rent management app for independent landlords and their tenants. It is built with Next.js, Supabase Auth and Postgres, and is designed for deployment on Vercel.

## First release

- Landlord dashboard for properties, units, tenants, leases, rent charges, payments, meter readings, deposits, and maintenance requests.
- A tenant portal that shows only the signed-in tenant's lease, rent ledger, readings, and maintenance requests.
- Landlord-issued tenant login credentials, with the ability to revoke access at any time.
- Row-level security in the `kiraya` Postgres schema. Bank statement import and reconciliation are excluded.

## Local setup

1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. Apply `supabase/migrations/202612180001_kiraya_rebuild.sql` to the linked Supabase project.
3. Install dependencies with `npm install`, then run `npm run dev`.

The service role key is server-only. Never add it to a `NEXT_PUBLIC_` variable or commit it.

## Deploy

Connect this repository to Vercel, add the environment variables above, and deploy the `main` branch to production.
