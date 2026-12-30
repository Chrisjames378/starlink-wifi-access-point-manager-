# SkyLink organization authorization policy

## Permission matrix

The server-side authorization helper evaluates only memberships already resolved from a verified Supabase Auth session. It requires an exact organization ID match and fails closed for missing sessions or malformed organization IDs.

| Permission | Allowed roles | Intended scope |
| --- | --- | --- |
| read | owner, admin, operator, viewer, billing | Read tenant-scoped dashboard and records |
| operate | owner, admin, operator | Network operations, subject to a separate device capability and approval check |
| manage | owner, admin | Organization and member administration |
| billing | owner, admin, billing | Billing and subscription management |
| owner | owner | Owner-only actions |

## Important enforcement rules

- Never create a session object from request-body roles, organization IDs, or user IDs. Pass the server-resolved session returned by `resolveCustomerSession`.
- Obtain the requested organization ID from a validated route parameter, then authorize that exact ID. Never silently substitute the user's first organization.
- A successful permission check does not replace tenant filters in database queries. Every query must include the authorized organization ID.
- `operate` permission is not permission to run arbitrary router commands. Device capability checks, read-only defaults, and explicit approval remain mandatory.
- Billing permission does not activate an entitlement. Only a future verified, reconciled payment workflow may do that.
- This helper is a reusable policy primitive; it does not automatically protect routes until each route explicitly calls it.
- The emergency `ADMIN_API_TOKEN` gate is separate from customer authorization.

## Validation

Automated tests cover role boundaries, cross-tenant denial, malformed organization IDs, and missing sessions. This is unit-level policy validation, not a live Supabase integration test.
