# Server-side device credential resolution

src/server/device-credentials.ts provides a fail-closed credential resolver for OpenWrt adapter construction.

## Trust boundary
- The resolver accepts only a persisted credential reference plus trusted organization/device identifiers created by server-side code.
- It never accepts a router URL, username or password from browser/request data.
- The backing DeviceSecretStore is an injected interface. Its implementation must use a server-side secret manager or protected encrypted store.
- Returned credentials are scoped to the exact organization, device and vendor before adapter construction.
- HTTPS origin validation, username/password length limits and control-character rejection are repeated before returning configuration.
- Missing, malformed, unknown, cross-tenant, cross-device and invalid secrets fail closed with non-sensitive reason codes.

## Not yet connected
No production secret manager, device onboarding route, persistent credential vault or physical router is configured by this module. The repository currently contains only the resolver contract and tests. Do not place actual router secrets in source control, browser storage, Notion, or chat. Wire the resolver only after a dedicated secret store and authenticated device-registration workflow are approved.