# SkyLink Command — Platform Rebuild Plan

**Status:** Foundation / audit in progress  
**Repository:** Chrisjames378/starlink-wifi-access-point-manager-  
**Working branch:** agent/skylink-platform-foundation  
**Production policy:** No production deployment, live billing, destructive migration, or live network-control action without explicit owner approval.

## 1. Existing foundation verified

The current `main` branch contains:
- React 19 + TypeScript + Vite dashboard.
- Express server in `server.ts`.
- Satellite propagation and CelesTrak TLE retrieval, with explicitly labeled fallback ephemerides.
- Open-Meteo weather and RainViewer radar endpoints.
- OpenAI/Groq hybrid AI orchestration routes and UI.
- Voucher, PDF, SMS/email dispatch, Revolut Merchant subscription and webhook routes.
- Notion and Basecamp documentation sync routes.
- Browser-local persistence for operational dashboard records.

The current package manifest does **not** yet declare Supabase, a router-vendor SDK, n8n, or a test runner. The visible dashboard code also contains a two-second simulated throughput/latency loop. Treat all simulated values and local demo records as demonstrations, not live network measurements or verified financial records, until replaced by authenticated data sources.

## 2. Target platform architecture

- **Vercel:** React dashboard and preview deployments, connected to GitHub.
- **Render:** Express/Python services and background workers where appropriate.
- **Supabase PostgreSQL:** Durable operational data, authentication integration, realtime subscriptions, migrations and Row Level Security.
- **OpenAI + Groq:** Server-side AI provider adapters, bounded tool access, fallback and audit traces.
- **n8n:** Event-driven and scheduled workflows; do not route high-frequency telemetry through n8n.
- **Termux:** Optional Android field agent with heartbeat, signed requests, offline queue and retry.
- **Revolut Merchant:** Sandbox-first subscription lifecycle, server-side webhook verification and idempotent entitlement updates.
- **Notion:** Project HQ, architecture, decisions, runbooks and release reports.
- **Cloudflare:** DNS, WAF, rate limiting and edge protection.
- **GitHub:** Branch protection, pull requests, CI and release history.
- **Sentry / Uptime Kuma:** Application exceptions and service availability.

## 3. Multi-vendor network adapter strategy

Implement a common adapter contract with capability discovery, health checks, normalized device/client/traffic models, command authorization and audit events.

Initial adapters:
1. OpenWrt — supported ubus / RPC or documented API, with least-privilege credentials.
2. MikroTik — RouterOS API/REST, with explicit per-command permissions.
3. UniFi — supported controller/API integration, with controller version capability checks.
4. Starlink — supported local/API telemetry only where the hardware and account expose it. Do not claim satellite control, beam steering, or Direct-to-Cell handover control.
5. Follow-on adapters: TP-Link Omada, Cisco, Aruba/HPE, Ruckus, Cambium, Grandstream, GL.iNet, pfSense and OPNsense.

No adapter may silently simulate success. Unsupported operations must return a clear capability/unsupported result. Configuration-changing commands require role checks, confirmation policy, validation and an audit record.

## 4. Core data domains

- Tenants, users, roles and device/site assignments.
- Router inventory, adapter capabilities and connection health.
- Access points, clients, sessions and measured traffic samples.
- Network events, QoS policies and configuration-change audit.
- Vouchers, plans, subscriptions, verified payment events and entitlements.
- AI conversations, tool invocations, provider/model metadata and usage budgets.
- Termux agents, heartbeats, queued telemetry and agent versions.
- Automation executions, alerts, incidents and backup verification.

Use migrations, Row Level Security, least privilege, retention rules and tested restore procedures. Never expose Supabase service-role credentials or AI/Revolut Merchant secrets to browser code.

## 5. Work phases and acceptance gates

### Phase A — Audit and safety baseline
- Inspect every source file, route, dependency and secret reference.
- Inventory mock/simulated values and current persistence.
- Add repeatable CI checks and a test strategy.
- Preserve existing behavior; create changes on feature branches.

### Phase B — Data and identity foundation
- Design Supabase schema and migrations.
- Add authenticated server-side data access and RLS tests.
- Move durable records out of browser-only localStorage while retaining offline-safe UI behavior.

### Phase C — Network adapter framework
- Define adapter interfaces and capability registry.
- Implement one vendor at a time, starting with a documented lab/test environment.
- Replace simulated client throughput with measured telemetry; label unavailable data honestly.

### Phase D — AI and automation
- Add provider-neutral OpenAI/Groq routing, quotas, timeout/retry policies and tool allowlists.
- Add n8n workflows for alerts, diagnostics, payment events, backups and reports.
- Require approval for impactful network changes.

### Phase E — Billing and customer access
- Verify Revolut Merchant webhooks server-side, enforce idempotency and reconcile subscription state.
- Keep Sandbox as the default. No live billing until explicit approval and end-to-end verification.

### Phase F — Hosting, observability and release readiness
- Configure Vercel previews and Render staging services.
- Add Cloudflare protections, Sentry, uptime checks and backup/restore drills.
- Run lint, typecheck, unit/integration/security tests and device/browser checks.
- Production release remains a separate owner-approved action.

## 6. Initial quality gates

- No secrets committed or exposed in client bundles.
- No production writes from development/test workflows.
- All external integrations have timeouts, bounded retries and clear degraded states.
- Payment entitlements only follow verified, idempotently processed provider events.
- Network commands are authenticated, authorized, validated and audited.
- Live, cached, estimated and simulated data are visibly distinguished.
- Tests cover adapter capability failures, webhook replay, tenant isolation and offline recovery.

## 7. Manus budget guardrail

Maximum planned Manus allocation: **300 credits**. Use the agreed workstream caps and preserve the 20-credit reserve. Stop and report before any allocation is exceeded. Do not spend credits on repeated visual redesign while foundational correctness is incomplete.

## 8. Immediate next audit tasks

1. Complete route-by-route review of `server.ts` including authentication, rate limits, Revolut Merchant verification and Notion sync.
2. Review all dashboard components for simulated data and unsafe client-side authority.
3. Inspect existing deployment and CI configuration.
4. Produce a concrete issue list with severity, file paths and testable fixes before broad implementation.
