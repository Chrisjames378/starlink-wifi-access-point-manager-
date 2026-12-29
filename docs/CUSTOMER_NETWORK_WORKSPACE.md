# SkyLink customer Network Workspace

## Current capability

The dashboard includes a separate **Workspace** navigation item for customer-scoped, read-only network data. It is intentionally separate from the local demo Nodes view.

A customer supplies a Supabase Auth access token from an authenticated session. The browser keeps that token only in component memory and sends it as a Bearer token to the same-origin SkyLink API. It is not written to local storage or cookies by this component.

The workspace:
1. Verifies the token through `GET /api/auth/session`.
2. Lists only memberships returned for the verified user.
3. Requests `GET /api/org/:organizationId/access` and displays the verified role/capability count.
4. Requires the `network:read` capability before requesting the network overview.
5. Loads sites and registered devices through `GET /api/org/:organizationId/network/overview`.

## Important limitations

- The current UI does not provide email/password sign-in, signup, invitation acceptance, password recovery, or session refresh. The access-token field is a temporary integration bridge, not the final customer login experience.
- This is a read-only overview. It does not discover routers, poll hardware, or execute configuration changes.
- Device rows are database registrations, not proof that a physical router is connected or online.
- Supabase project configuration and the reviewed migrations are prerequisites. No project credentials are embedded in the application and no migration is automatically applied.
- The server's service-role key must remain server-side. Never expose it through a `VITE_*` variable.

## Required configuration before live customer testing

Configure a dedicated SkyLink Supabase project with `SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`. Review the SQL migrations against that project's schema before applying them. Create test users and tenant memberships, then validate cross-tenant access with separate test organizations.

## Validation

The Workspace UI is covered by the repository's TypeScript check and production Vite build. API authorization and tenant isolation are covered by the server unit tests. A successful CI run does not establish that a live Supabase project, customer login, or physical network device is connected.
