# Device uptime and availability calculations

The pure uptime summarizer in `src/network/uptime.ts` converts source-labelled device observations into conservative duration totals.

- Only observations explicitly labelled `live` are used.
- A sample is held forward only until the next sample or the configured maximum gap (default 15 minutes).
- Time after the maximum gap is unknown, not silently counted as online or offline.
- Availability is online time divided by observed time. Coverage is observed time divided by the requested window; both are reported so sparse telemetry cannot look like strong uptime.
- Offline, degraded and error durations are separate. State transitions are counted only when adjacent samples are within the maximum gap.
- Simulated/cached/estimated records, malformed timestamps and observations outside the requested window are ignored.
- This is a calculation over persisted observations, not an active probe or a guarantee of service availability. It becomes meaningful only after trusted live device-health samples are stored.

The module does not write to the database, schedule probes, or claim physical router connectivity. A production history endpoint still requires tenant-scoped persistence and a verified live telemetry pipeline.
