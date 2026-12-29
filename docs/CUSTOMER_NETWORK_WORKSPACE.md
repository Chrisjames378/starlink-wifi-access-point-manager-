# SkyLink customer Network Workspace

## Current capability

The dashboard includes a separate **Workspace** navigation item for customer-scoped, read-only network data. It is intentionally separate from the local demo Nodes view.

Customers can sign in with their Supabase Auth email and password through `POST /api/auth/sign-in`. The server calls Supabase Auth with the publishable key and returns a validated access/refresh-token pair. The browser keeps the access token only in component memory and sends it as a Bearer token to the same-origin SkyLink API; it does not write tokens to local storage or cookies.

The workspace:
1. Submits credentials to `POST /api/auth/sign-in`; the server applies a basic per-IP in-memory throttle (eight attempts per 15-minute window).
2. Verifies the returned access token through `GET /api/auth/session`.
3. Rotates access and refresh tokens through `POST /api/auth/refresh` shortly before expiry; the replacement token pair is kept in component memory only.
4. Revokes the provider session through `POST /api/auth/sign-out` when the customer disconnects.
5. Lists only memberships returned for the verified user.
6. Requests `GET /api/org/:organizationId/access` and displays the verified role/capability count.
7. Requires the `network:read` capability before requesting the network overview.
8. Loads sites and registered devices through `GET /api/org/:organizationId/network/overview`.

## Important limitations

- Signup, invitation acceptance, and password recovery are not yet implemented. Refresh and sign-out are implemented; a refresh failure clears the in-memory session and requires the customer to sign in again.
- This is a read-only overview. It does not discover routers, poll hardware, or execute configuration changes.
- Device rows are database registrations, not proof that a physical router is connected or online.
- The sign-in throttle is process-local and resets when the server restarts; it is not a substitute for a shared production rate limiter, account-level abuse controls, or edge protection. Refresh and sign-out also depend on the configured Supabase Auth service.
- Supabase project configuration and the reviewed migrations are prerequisites. No project credentials are embedded in the application and no migration is automatically applied.
- The server's service-role key must remain server-side. Never expose it through a `VITE_*` variable.

## Required configuration before live customer testing

Configure a dedicated SkyLink Supabase project with `SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`. Review the SQL migrations against that project's schema before applying them. Create test users and tenant memberships, then validate cross-tenant access with separate test organizations.

## Validation

The Workspace UI is covered by the repository's TypeScript check and production Vite build. API authorization, sign-in input handling, provider response validation, and tenant isolation are covered by server unit tests. A successful CI run does not establish that a live Supabase project, customer login, or physical network device is connected.
