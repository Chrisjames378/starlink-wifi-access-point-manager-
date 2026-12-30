# Trusted device health ingestion

`src/server/record-device-health.ts` persists a successful OpenWrt connection-test result only when it is explicitly labelled live and has a recognized state and valid timestamp.

The service reads the device's site from the server-side, organization-filtered device row; it never accepts a site ID from the browser. It then writes a source-labelled observation using the service-role credential, with bounded timeouts, no-store, omitted browser credentials and redirect rejection. Only non-sensitive diagnostic metadata (latency, client count and whether the client read succeeded) is stored.

The connection-test route reports whether the observation was persisted separately from the router result. A successful physical probe is not hidden if history storage is unavailable, and the UI/API must not imply persistence when the write fails.

This is request-triggered ingestion from an authenticated read-only OpenWrt test, not a scheduled monitoring agent. It requires the health-history migration to be applied in the dedicated SkyLink database before inserts can succeed. No migration is applied automatically.
