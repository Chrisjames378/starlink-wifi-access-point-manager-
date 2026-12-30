# Device outage and recovery event derivation

`src/network/outage-events.ts` derives deterministic incident records from stored, source-labelled observations.

- Only explicitly live observations are considered; simulated, cached and estimated samples are ignored.
- Offline and error observations create outage incidents; degraded observations create degraded incidents.
- A timely live online observation confirms recovery.
- If the evidence gap exceeds the configured maximum, the incident is marked unknown, not recovered. A later non-online sample starts a separate incident.
- Severity can escalate within an incident from degraded to outage or error.
- Future and malformed timestamps are ignored; duplicate timestamps retain the final supplied observation.
- An incident is open only while the latest evidence is within the maximum gap.

This is event derivation only. It does not write to the database, schedule probes, send notifications, or establish physical device state beyond the source-labelled observations supplied to it. Customer reporting requires tenant-scoped history reads and should show unknown evidence periods explicitly.
