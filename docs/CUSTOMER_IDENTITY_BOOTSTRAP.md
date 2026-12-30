# SkyLink customer identity bootstrap

## Purpose

The server exposes `GET /api/auth/session` as a same-origin session bootstrap endpoint. It accepts a Supabase Auth access token in the Authorization header, validates that token with Supabase Auth, and then retrieves the authenticated user's SkyLink organisation memberships.

Example request:

```http
GET /api/auth/session
Authorization: Bearer <supabase-access-token>
```

A successful response contains only the user's ID, email, and memberships (`organizationId` and `role`). Unknown membership roles and unrelated database columns are discarded. Responses are marked `Cache-Control: no-store`.

## Required server configuration

- `SUPABASE_URL`: URL of the dedicated SkyLink Supabase project.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: Supabase publishable key. This key is designed to be public and is used to validate the user's access token with Supabase Auth.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only service role key used for the membership lookup. Never put this key in browser code, public environment variables, logs, or client responses.

The Supabase project must have the SkyLink core migration applied before memberships can be returned. No migration is applied by this code.

## Security boundaries

- A client-supplied user ID or role is never trusted.
- The access token is verified against the Supabase Auth user endpoint before any membership query.
- Membership lookup is constrained to the verified Auth user ID.
- The response is not an authorization grant for operational actions. Every customer-facing write or sensitive read must still enforce organisation membership and the minimum role on the server.
- The emergency `ADMIN_API_TOKEN` gate remains separate and is not a substitute for customer identity or tenant authorization.
- No signup, password reset, invitation, organisation creation, role management, or customer login UI is implemented by this endpoint.
- Provider failures fail closed; no local or synthetic identity is returned.

## Validation status

Unit tests cover bearer parsing, Supabase token validation, membership filtering, and missing configuration. CI must pass on the commit before this milestone is treated as validated. A live Supabase project and credentials have not been supplied, so no live authentication test has been performed.
