# Kiraya CSV import templates

Fill the CSV templates in `templates/` and keep the header row unchanged. Use UTF-8 CSV. Leave optional values blank; do not enter `NULL` or `N/A`. Dates must use `YYYY-MM-DD`; money and meter readings should be plain numbers without currency symbols or thousands separators.

## Import keys and order

The `*_key` columns are temporary labels you choose to connect rows across files. They are not database IDs. Use a unique, stable key for each property, unit, tenant, and lease (for example `P001`, `U001`, `T001`, `L001`). References must match the corresponding key exactly.

Prepare files in this order:

1. `properties.csv`
2. `units.csv` (each `property_key` must exist in properties)
3. `tenants.csv`
4. `leases.csv` (property, unit, and tenant keys must exist; `unit_key` must belong to the selected property)
5. `rent_charges.csv`, `payments.csv`, `meter_readings.csv`, `maintenance_requests.csv`, `deposit_transactions.csv`, and `notes.csv`

For lease-related rows, use a `lease_key` from `leases.csv`. The tenant key must identify the tenant on that lease. For notes, `tenant_key` and `property_key` are optional; leave either blank for a general note or a note linked to only one record.

## Allowed values and defaults

- `property_type`: any descriptive text (for example `Apartment`, `House`, `Commercial`).
- `unit_type`: examples include `1BHK`, `2BHK`, `Office`, `Warehouse`, and `Godown` (default `1BHK`). `electricity_rate` is ₹ per unit and `monthly_maintenance` is the fixed monthly amount. `bedrooms`: whole number, zero or greater. Unit `status`: `vacant`, `occupied`, or `maintenance` (default `vacant`).
- `deposit_months`: negotiated deposit of 1 to 3 months. Monthly bills are generated after meter readings and are due on the 6th. Lease `status`: `active`, `ended`, or `draft` (default `active`). A unit can have only one active lease.
- `rent_charges.csv`: `label` defaults to `Rent`; `paid_amount` defaults to `0`; status is `due`, `paid`, or `void` (default `due`).
- `payments.csv`: `paid_on` defaults to today; `method` defaults to `Bank transfer`; amount must be greater than zero.
- `meter_readings.csv`: `reading_type` defaults to `Electricity`; `reading_date` defaults to today.
- `maintenance_requests.csv`: status is `open`, `in_progress`, or `resolved` (default `open`).
- `deposit_transactions.csv`: `transaction_type` is `received`, `refund`, or `deduction`; amount must be greater than zero; date defaults to today.

IDs, owner IDs, authentication profiles, creation timestamps, and update timestamps are generated or assigned by Kiraya during import. Tenant portal access is intentionally managed from the app so credentials and revocations stay under the landlord's control. Workspace admin access is managed in **Admin access**. Lease move-outs are recorded through the app so the lease and unit statuses stay consistent.
