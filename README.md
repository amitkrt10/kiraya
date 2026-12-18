# Kiraya

Kiraya is a rent management app for independent landlords and their tenants. It is built with Next.js, Supabase Auth and Postgres, and is designed for deployment on Vercel.

## First release

- Landlord dashboard for properties, units, tenants, leases, rent charges, payments, meter readings, deposits, and maintenance requests.
- A tenant portal that shows only the signed-in tenant's lease, rent ledger, readings, and maintenance requests.
- Landlord-issued tenant login credentials, with the ability to revoke access at any time.
- Google sign-in for landlords and owner-controlled workspace admin invitations with immediate revocation.
- Row-level security in the `kiraya` Postgres schema. Bank statement import and reconciliation are excluded.

## Local setup

1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. Apply the SQL files in `supabase/migrations` in numerical order to the linked Supabase project.
3. Install dependencies with `npm install`, then run `npm run dev`.

The service role key is server-only. Never add it to a `NEXT_PUBLIC_` variable or commit it.

## Google sign-in setup

The app's Google sign-in button uses Supabase OAuth. In Google Cloud, create an OAuth client for a web application and configure:

- Authorized JavaScript origin: `https://kiraya-gamma.vercel.app`
- Authorized redirect URI: `https://kgmhukjqliwvlbieoayv.supabase.co/auth/v1/callback`

In Supabase, enable Google under **Authentication → Sign In / Providers**, then enter the Google client ID and client secret. Under **Authentication → URL Configuration**, set the Site URL to `https://kiraya-gamma.vercel.app` and add `https://kiraya-gamma.vercel.app/auth/callback` to the redirect URL allow list. Keep the Google client secret in Supabase, not in the app or GitHub.

## Workspace admins

The workspace owner can invite another admin from **Admin access** in the dashboard. The invitee signs in with Google using the exact invited email address. Admins share access to the whole workspace; the owner can revoke it from the same page.

For password sign-up confirmation and reset emails to reach users outside your Supabase organization, configure a custom SMTP provider under **Authentication → Emails → SMTP Settings**.

## Deploy

Connect this repository to Vercel, add the environment variables above, and deploy the `main` branch to production.
