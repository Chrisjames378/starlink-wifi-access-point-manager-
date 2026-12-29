# Device onboarding validation

`src/server/device-onboarding.ts` adds the validation and authorization boundary for registering a network device.

- Requires UUID-shaped organization and site identifiers and a supported vendor.
- Bounds and sanitizes display name and optional model.
- Ignores caller-supplied management mode, connection state, capabilities and credential fields.
- Every accepted device starts `read_only`, `unconfigured`, with no advertised capabilities.
- Device registration authorization requires a Supabase-verified membership with `network:manage` (owner, admin or operator). Viewer and billing roles are denied.

This is a tested validation/authorization foundation, not yet a public registration endpoint or database write. A future route must resolve the customer session itself, verify the site belongs to the organization, use the server-only database credential, rate-limit requests and audit the registration. No migrations have been applied and no router is contacted.