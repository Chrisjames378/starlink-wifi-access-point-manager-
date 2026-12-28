# SkyLink Command — Initial Security & Reality Audit

**Scope:** Read-only review of the current `main` branch source, with findings captured on `agent/skylink-platform-foundation`. This is an initial source review, not a penetration test or runtime verification.

## High-priority findings

### SEC-001 — PayPal webhook verification is optional
**Severity:** Critical before live billing  
**Location:** `server.ts`, `POST /api/paypal/webhook`  
The route only verifies the PayPal signature when both API credentials and a webhook ID are configured. If either is absent, the route still accepts the event, logs it and returns HTTP success with `verified: false`. No entitlement should ever be changed from an unverified event.  
**Required fix:** Reject webhook processing unless signature verification succeeds; validate required transmission headers; persist event IDs with a unique constraint for idempotency; reconcile subscription state against PayPal; only then update entitlements.

### SEC-002 — Sensitive operations have no visible user authentication/authorization layer
**Severity:** Critical before public exposure  
**Locations:** `POST /api/bots/broadcast`, `POST /api/telegram/alert`, `POST /api/oppo-sms/notify`, voucher dispatch routes, PayPal create/verify routes and AI orchestrator routes.  
The reviewed route handlers apply per-IP rate limits to some endpoints, but no shared authenticated admin/customer authorization middleware is visible in the reviewed server sections. Several routes can initiate outbound messages or create provider-side subscriptions.  
**Required fix:** Add Supabase Auth/JWT verification, tenant scoping and role/capability authorization. Protect admin actions and restrict public endpoints to narrowly defined customer actions with abuse controls.

### SEC-003 — Telegram webhook accepts requests when no secret is configured
**Severity:** High  
**Location:** `POST /api/telegram/webhook`  
The route checks the secret only if `TELEGRAM_WEBHOOK_SECRET` is non-empty. An unset secret therefore disables webhook authentication.  
**Required fix:** Fail closed when the secret is missing; compare secrets safely; reject all webhook requests until the secret is configured.

### SEC-004 — PayPal subscription verification is not an entitlement system
**Severity:** High  
**Location:** `POST /api/paypal/subscriptions/verify` and `POST /api/paypal/webhook`  
The verification route fetches a subscription from PayPal and returns its status, but the webhook route currently only logs event metadata. The reviewed code does not show durable subscription records, ownership binding, event idempotency or entitlement activation/deactivation.  
**Required fix:** Store provider subscription IDs against authenticated customers, verify ownership, reconcile provider status and update entitlements transactionally.

### SEC-005 — AI tool claims exceed actual network-control capability
**Severity:** High  
**Location:** `executeOrchestratorTool()`, `manage_hotspot_access` branch  
The tool returns an `ok` result and a browser `clientAction` for access changes, while its own response says it is only checked against browser-session records. This is not a real router-side authorization or MAC enforcement operation.  
**Required fix:** Return a simulated/preview status until a real, authenticated router adapter performs the operation and confirms the result. Never claim an unlock/revoke was applied based only on client state.

## Reliability and data-integrity findings

### DATA-001 — Dashboard throughput and latency are simulated
**Severity:** High for operational accuracy  
**Location:** `src/App.tsx`, comment `Simulated Wi-Fi throughput & latency loop`  
A two-second timer changes device rates and generates random aggregate download/upload/latency samples. These must not be presented as measured network telemetry.  
**Required fix:** Introduce explicit source metadata (`live`, `cached`, `estimated`, `simulated`), default demo data to clearly labeled demo mode, and source live readings from authenticated adapters.

### DATA-002 — Durable records currently rely on browser localStorage
**Severity:** High for multi-user operation  
**Location:** `src/App.tsx` and README  
The README states that devices, vouchers, transactions, QoS settings and other records persist in browser localStorage. This is per-browser storage, not a shared, server-authoritative database.  
**Required fix:** Move authoritative records to Supabase PostgreSQL with migrations, RLS, tenant isolation, audit trails and offline-safe synchronization.

### DATA-003 — Voucher PDF route accepts caller-supplied voucher details
**Severity:** Medium  
**Location:** `GET /api/dispatch/voucher-pdf`  
The route generates a PDF from a syntactically valid caller-provided code and optional amount/duration; the reviewed handler does not validate that the voucher exists, is paid, belongs to the requester or is active.  
**Required fix:** Resolve the voucher from the server database and render only server-authoritative fields; protect private voucher data.

### DATA-004 — Process-local rate limits are not distributed
**Severity:** Medium  
**Location:** `server.ts` rate-limit maps  
Rate-limit counters are held in memory and will reset on restart and differ across multiple service instances.  
**Required fix:** Use a shared store (for example Redis or database-backed limits) for public and high-impact endpoints, with proxy-aware client IP handling.

## Product capability boundaries

- Starlink dish gRPC is explicitly reported as unavailable from the cloud preview; the bot reports `daemon_offline`. A secure local bridge is needed for real dish metrics.
- The README and UI include simulated/demo dashboard values. These need prominent labeling until live sources are connected.
- No Supabase dependency or Supabase configuration appears in the inspected `package.json` and `.env.example`.
- No router-vendor adapter package or capability registry appears in the inspected project manifest.
- No n8n configuration or workflow files were found in the inspected root/project structure; n8n remains a planned integration.
- Package scripts expose `lint` and `build`, but no automated test script or test runner is declared in the inspected `package.json`.
- Current PayPal plan list is weekly and monthly; requested day, 6-month and annual plans are not represented in the inspected plan configuration.

## Remediation order

1. Fail-closed webhook verification and authentication/authorization baseline.
2. Explicitly mark demo data; remove false-success results from AI hotspot access tools.
3. Add Supabase schema, RLS, server-side persistence and idempotent payment/event processing.
4. Add adapter contract and read-only router discovery/telemetry.
5. Add n8n workflows for notifications, diagnostics, backup verification and reporting.
6. Add automated unit/integration/security tests and staging deployment checks.

**Release gate:** Do not enable PayPal live mode, public admin routes, or real router-changing operations until the relevant remediation and tests pass.
