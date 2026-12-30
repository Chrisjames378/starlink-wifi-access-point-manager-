# Tenant-scoped device health reports

`src/server/org-device-health.ts` reads the health-history table for a verified organization member with `network:read`, filters by organization and a maximum seven-day window, and caps the result set at 5,000 observations.

The service validates device IDs, state/source labels and timestamps, then derives uptime coverage and outage/recovery incidents using the pure network modules. Only live samples contribute to availability or incidents; non-live records are ignored by those calculations. Missing evidence remains unknown. The query uses a server-only service-role key, no-store, omitted browser credentials, redirect rejection and an eight-second timeout.

This is a read/report service, not a background scheduler. It requires the health-history migration to exist in the dedicated SkyLink database. It currently returns reports only for devices with valid rows in the requested window; a dashboard can join these reports to the device inventory and label missing reports as no history.
