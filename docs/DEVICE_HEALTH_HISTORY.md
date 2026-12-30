# Device health history storage

Migration: `20261230000100_skylink_device_health_history.sql`

The migration adds `skylink_device_health_samples` for durable, source-labelled device state observations.

- States are constrained to online, offline, degraded or error.
- Sources distinguish live, cached, estimated and simulated observations.
- Each sample is linked to a site and device in the same organization using composite tenant foreign keys.
- Observation and receipt timestamps are stored separately.
- Row Level Security permits read access only to owner, admin, operator and viewer members of the matching organization.
- Browser roles cannot insert, update or delete health samples. Trusted server ingestion must use a server-only credential.
- Tenant/device/time indexes support bounded history queries.

This is a schema foundation only. The migration has not been applied, and no ingestion job or live health history endpoint is claimed. Before applying, verify the dedicated SkyLink database, migration order and actual existing schema. A future ingestion service must accept observations only from a verified adapter, enforce tenant/device context server-side, reject future or malformed timestamps, bound batch sizes, and never promote simulated or cached data to live.
