# SkyLink integration capability matrix

This matrix distinguishes planned vendors from verified integrations. Listing a vendor in the database schema or UI does not mean its hardware has been connected or tested.

| Vendor / platform | Registry entry | Adapter implementation | Live hardware verified | Current safe state |
|---|---:|---:|---:|---|
| Starlink | Yes | No | No | Unconfigured; local bridge required for dish telemetry |
| OpenWrt | Yes | Yes (read-only ubus) | No | Adapter code and mocked tests only; not registered or connected to physical hardware |
| MikroTik | Yes | No | No | Unconfigured |
| UniFi | Yes | No | No | Unconfigured |
| TP-Link Omada | Yes | No | No | Unconfigured |
| Cisco | Yes | No | No | Unconfigured |
| Aruba / HPE | Yes | No | No | Unconfigured |
| Ruckus | Yes | No | No | Unconfigured |
| Cambium | Yes | No | No | Unconfigured |
| Grandstream | Yes | No | No | Unconfigured |
| GL.iNet | Yes | No | No | Unconfigured |
| pfSense | Yes | No | No | Unconfigured |
| OPNsense | Yes | No | No | Unconfigured |

## Adapter acceptance gate

A vendor may only be reported as integrated after all of the following are true:

1. The adapter uses server-side credentials resolved from a secret reference; credentials never come from browser input.
2. Read-only health, inventory, client and metric methods have vendor-specific tests.
3. Returned telemetry identifies its source as live, cached, estimated or simulated.
4. Every write capability is denied by default and requires authenticated tenant membership, role/capability authorization, an explicit approval path and an audit record.
5. Hardware-in-the-loop testing confirms the vendor API response and the actual device state.
6. Timeouts, retries, rate limits and vendor API failures are handled without reporting false success.

## Current status

The adapter types and registry are scaffolding, and the registry intentionally starts empty, so no vendor is falsely represented as connected. OpenWrt has a read-only adapter implementation for authenticated health, router identity, wireless clients and optional DHCP lease enrichment; its transport tests are mocked and no physical router has been verified. The organisation workspace currently reads tenant-scoped inventory records from Supabase and classifies last-seen telemetry as recent (within 15 minutes), stale or unknown. This freshness label does not independently prove device connectivity.

Do not connect live routers or enable configuration changes as part of this foundation work.

## Connected-client inventory

The customer workspace now reads a tenant-scoped client inventory from `skylink_network_clients`. Records can associate a client MAC address with a site and optional access-point device, plus bounded hostname, IPv4 address, vendor hint, observation source and first/last-seen timestamps. The API is read-only, capped at 200 rows, validates identifiers and address formats, and never accepts browser-side writes.

This is an inventory data model and display path, not a live discovery integration. The table remains empty until a trusted server-side ingestion path receives observations from supported network hardware. Do not manually mark records as live or infer connection status from a stored client row.


## Historical client traffic model

Migration `20261229000500_skylink_client_traffic.sql` adds append-only, tenant-scoped client traffic snapshots. Each sample stores cumulative receive/transmit byte counters, the observation source, the router observation time and the server receipt time. A composite foreign key ensures the sample's organization, site and client all match. Browser roles can read only through RLS for owner, admin, operator and viewer memberships; billing-only members are excluded. Browser roles cannot insert, update or delete samples.

Traffic values are cumulative counters, not precomputed throughput. A future ingestion/analytics layer must calculate deltas between consecutive samples, handle router counter resets and counter wrap safely, reject out-of-order observations where appropriate, and preserve the distinction between live and non-live data. No traffic samples are currently ingested, and this migration has not been applied.


## Trusted OpenWrt client ingestion foundation

The server-only module `src/server/client-ingestion.ts` accepts a configured OpenWrt adapter and server-created organization/site/device context. It accepts only connected observations labelled `live`, validates MAC/IP/timestamps/counters, deduplicates each MAC within a batch, caps batches at 500, and sends the normalized observations to a Supabase RPC using the service-role key. Simulated, cached, malformed and disconnected observations are not written.

Migration `20261229000600_skylink_client_ingestion_rpc.sql` adds the transactional database function. It verifies that the access point belongs to the same organization and site, upserts the client inventory while preserving the earliest first-seen and latest last-seen timestamps, and stores cumulative RX/TX snapshots. A unique organization/client/observation-time key makes repeated samples idempotent. The function is executable only by Supabase `service_role`; browser roles cannot call it.

**Not yet connected to a running router:** no public ingestion route, scheduler, credential resolver or physical OpenWrt device has been configured. The module is a tested server-side building block. Do not register credentials or apply migrations until the dedicated SkyLink Supabase project and protected router management network are confirmed.


## Client traffic intelligence (read-only)

`src/server/org-client-traffic.ts` reads a bounded set of tenant-filtered historical samples through the server-only Supabase service role. It accepts a maximum seven-day query window and 5,000 rows. Analytics use only records labelled `live`; simulated, cached, estimated and malformed rows are excluded. Consecutive cumulative counter readings are converted into byte deltas and per-second rates. Counter decreases are treated as resets and never emitted as negative traffic. Duplicate or non-increasing timestamps do not produce rates.

Authenticated customers with `network:read` can retrieve summaries from `GET /api/org/:organizationId/network/traffic`. The customer workspace now displays live-labelled download/upload rates, observed byte totals, sample count and counter resets. These are historical interval rates, not a promise of instantaneous throughput; the rate is unavailable until two valid samples exist.

The endpoint and UI are code-complete and CI-tested, but no traffic data is currently ingested and migration `20261229000500_skylink_client_traffic.sql` remains unapplied. The API will not produce live metrics until the dedicated SkyLink database is configured and a physical router supplies genuine observations.


## Network health alert rules

`src/network/health-alerts.ts` derives conservative read-only alerts from the tenant-scoped overview already returned to an authenticated customer. It flags devices whose stored connection state is offline, error or degraded; stale/unknown device telemetry; and live-labelled client observations older than 15 minutes or without a valid last-seen time. Non-live client records are not treated as disconnected clients. Alerts are ordered by severity and include their stored observation time where available.

These are freshness and stored-state indicators only. They do not actively ping devices, prove that a device is currently offline, or send email/SMS notifications. A real alert-delivery service requires configured notification destinations, consent, provider credentials, delivery retries and an auditable event lifecycle. The current implementation deliberately does not send notifications.


## Explainable network diagnostics

`src/network/diagnostics.ts` adds deterministic troubleshooting guidance from the authenticated workspace's stored device states, source-labelled client inventory and live-labelled traffic summaries. It highlights recorded offline/error device states, stale device telemetry, counter resets and insufficient consecutive traffic samples. Each finding includes the evidence used and a cautious manual check; no automatic remediation is issued.

This is an explainable rule engine, not a generative AI model or predictive anomaly detector. It deliberately does not label a high byte rate as abnormal without a per-network baseline, and it ignores non-live traffic. The workspace also loads the network overview independently of traffic analytics so an unavailable traffic table does not hide the rest of the network view. No traffic samples are generated or inferred by this feature.


The diagnostics engine also correlates stale observations across an access point: when at least three live-labelled client records associated with the same AP exceed the 15-minute freshness window, it raises a possible shared access-point/collector issue. This is a cautious correlation, not proof of an AP outage; simulated/cached clients and fresh observations are excluded. The freshness window is validated and can be overridden in unit tests, while the customer workspace uses the conservative 15-minute default.


## Historical client traffic trends

Client traffic summaries now include up to 24 UTC-hour buckets derived from valid adjacent live cumulative-counter observations. Each bucket reports received bytes, sent bytes and the number of completed counter intervals; counter-reset intervals and non-live observations are excluded. The customer workspace displays the latest six populated buckets per client. Empty hours are omitted rather than shown as zero usage.

This is historical observed traffic, not a forecast or a continuous throughput graph. The first counter sample in the requested query window has no preceding baseline in that response, so its traffic delta is not counted. A bucket is only as complete as the stored observations and may represent partial-hour coverage. No physical router has yet been verified in this environment, so the feature remains empty until trusted live observations are ingested.


## Server-side device credential resolution

`src/server/device-credentials.ts` now defines a fail-closed resolver contract for OpenWrt credentials. It accepts only a persisted reference and trusted server-created organization/device scope, rejects cross-tenant or cross-device secret substitution, validates HTTPS origins and credential bounds, and returns non-sensitive failure codes. Unit tests cover missing/malformed references, unknown secrets, tenant mismatch, invalid endpoints and secret-store failures.

**Important limitation:** this is a resolver interface with an injected secret-store contract, not a deployed vault. No secret-manager backend, onboarding API, credential persistence or physical router is connected. The adapter registry remains empty. Do not claim router integration is live until those pieces and hardware-in-the-loop tests are completed.


## Device onboarding validation

`src/server/device-onboarding.ts` provides a tested validation and role gate for future device registration. It validates tenant/site UUIDs, supported vendors and bounded display/model fields; it ignores caller attempts to set management mode, connection state, capabilities or credentials. Accepted devices are forced to `read_only`, `unconfigured` and an empty capability list. Only Supabase-verified owner/admin/operator memberships have `network:manage`; viewer and billing roles are denied.

This is not a live router connection. The authenticated registration route and atomic server-side RPC are now implemented; the RPC verifies site ownership, enforces read-only defaults, and writes an audit event. The migration remains unapplied and the route cannot complete until the dedicated SkyLink database is configured. No router is contacted.


## Atomic device registration API

`POST /api/org/:organizationId/network/devices` now resolves the customer session server-side and requires an `Idempotency-Key` UUID. It uses the path organization ID (never a body-supplied tenant), checks `network:manage`, and calls a server-only RPC. The RPC independently verifies owner/admin/operator membership and site ownership, forces `read_only` + `unconfigured` + no capabilities, then creates the device, idempotency record and audit event in one transaction. The service-role-only function is covered by schema tests. The migration remains unapplied; the endpoint will return a configuration/database error until the dedicated SkyLink schema exists. No physical router is contacted.


## Registration idempotency hardening

The atomic registration RPC now binds each tenant-scoped idempotency key to a SHA-256 fingerprint of the normalized site/vendor/name/model request. A transaction-scoped advisory lock serializes concurrent retries using the same key. An exact retry returns the original device ID without creating a second audit/device record; reusing the same key with different details is rejected and mapped to HTTP 409. The service rejects unsafe Supabase URL components, omits browser credentials, and does not expose provider error details. These guarantees are code- and schema-test covered; the migration remains unapplied.


## Customer-facing device onboarding

The customer workspace now presents a device registration form to verified organization members whose access response includes `network:manage`. It uses the loaded tenant site list and supported vendor allowlist, posts through the bearer-authenticated API with an idempotency key, and reloads the overview after registration. Organization changes clear the selected site and previous registration status. The UI explicitly describes registration as inventory-only: no router connection, credential entry, or configuration change occurs. API client tests cover successful registration, invalid input, permission denial and idempotency conflict.


### Registration and adapter validation follow-up

The customer device form defaults to the first site returned for the selected organization if no site has yet been selected, while retaining tenant-scoped site selection. The registration migration's malformed/duplicated DDL was corrected and now has regression assertions for its fingerprint constraint, service-role grant and single RPC definition. OpenWrt credential validation now rejects actual ASCII control characters in both username and password; tests exercise real newline characters. These remain mocked/static checks, not a live router or database verification.
