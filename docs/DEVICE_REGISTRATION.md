# Atomic device registration

SkyLink now has a server-side registration service and a database RPC migration.

- Customer identity is resolved by Supabase Auth; the service checks the verified membership for `network:manage`.
- The registration RPC independently checks the actor's owner/admin/operator membership and verifies the site belongs to the supplied organization.
- Device records are forced to `read_only`, `unconfigured`, with no capabilities, regardless of client payload.
- The RPC creates the device, stores an organization-scoped idempotency key bound to a SHA-256 fingerprint of the normalized request, and writes an audit event in one database transaction. A transaction-scoped advisory lock serializes concurrent retries; reusing a key with different device details returns HTTP 409.
- RPC execution is restricted to the Supabase `service_role`; browser roles cannot call it.
- The authenticated HTTP route requires a Supabase-verified bearer session and a UUID `Idempotency-Key`. The API service uses a server-only service key, no-store requests, omitted browser credentials, redirect rejection, safe URL validation and a bounded timeout.

## Not yet live
The migration `20261229000700_skylink_device_registration.sql` is committed but has NOT been applied. The HTTP route is present, but will fail closed until the dedicated SkyLink schema is configured and the migration is reviewed and applied. No production database, router credentials or physical device are connected. HTTP-level integration tests and hardware-in-the-loop verification remain outstanding; never accept actor IDs or roles from request bodies.

## Customer workspace

The authenticated customer workspace now exposes a registration form only when the verified organization access response includes `network:manage`. The form uses the organization's loaded site list and supported vendor allowlist, validates bounded device name/model values in the browser API client, and submits through the bearer-authenticated registration route with a fresh idempotency UUID. After success, it reloads the organization overview. New records remain `read_only` and `unconfigured`; the UI explicitly states that registration does not connect to or modify a router. Switching organizations clears the selected site and prior registration status.


### Migration integrity follow-up

The registration migration now has a single canonical RPC definition, a SHA-256 fingerprint constraint, explicit service-role table privileges, tenant-scoped idempotency locking and the original audit write in the same transaction. Static schema tests guard the DDL shape and RPC security. CI validates TypeScript, automated tests and the dashboard build; the migration has not been executed against a live database.
