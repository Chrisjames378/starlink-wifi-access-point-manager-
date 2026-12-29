# Atomic device registration

SkyLink now has a server-side registration service and a database RPC migration.

- Customer identity is resolved by Supabase Auth; the service checks the verified membership for `network:manage`.
- The registration RPC independently checks the actor's owner/admin/operator membership and verifies the site belongs to the supplied organization.
- Device records are forced to `read_only`, `unconfigured`, with no capabilities, regardless of client payload.
- The RPC creates the device, stores an organization-scoped idempotency key and writes an audit event in one database transaction.
- RPC execution is restricted to the Supabase `service_role`; browser roles cannot call it.
- The API helper uses a server-only service key, no-store requests, redirect rejection and bounded timeout.

## Not yet live
The migration `20261229000700_skylink_device_registration.sql` is committed but has NOT been applied. The helper is not mounted as a public HTTP route yet. No production database, router credentials or physical device are connected. Before enabling a route, add HTTP integration tests and ensure a valid customer session is resolved server-side; never accept actor IDs or roles from request bodies.