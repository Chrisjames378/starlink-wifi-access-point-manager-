# SkyLink organization permission model

The server-side capability helper maps the five database roles to explicit permissions:

| Role | Dashboard | Network read | Network manage | Members manage | Billing |
|---|---:|---:|---:|---:|---:|
| Owner | Yes | Yes | Yes | Yes | Manage |
| Admin | Yes | Yes | Yes | Yes | Manage |
| Operator | Yes | Yes | Yes | No | No |
| Viewer | Yes | Yes | No | No | No |
| Billing | Yes | No | No | No | Manage |

## Security requirements

- Build the session with `resolveCustomerSession`; do not accept a role or membership list from browser input.
- Call `hasOrganizationCapability(session, organizationId, capability)` on the server for every tenant-scoped operation.
- Derive the organization ID from a validated route/resource and verify membership before querying or mutating tenant data.
- Keep row-level security enabled as a second boundary. The service-role key bypasses RLS and must never be sent to the browser.
- Deny by default when session, organization ID, membership or capability is missing.
- Audit sensitive administrative, network-control and billing actions before enabling them.

## Current implementation boundary

This commit adds and tests the capability decision function. It does not yet attach middleware to every existing API route, create customer login screens, or enable router commands. Those integrations require route-by-route review and dedicated Supabase configuration. Database migrations remain unapplied.
