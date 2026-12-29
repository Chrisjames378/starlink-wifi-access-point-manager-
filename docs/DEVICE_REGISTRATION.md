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