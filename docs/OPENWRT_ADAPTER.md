# OpenWrt adapter (read-only foundation)

## Supported
- Authenticated ubus session login
- Read-only system board and system info checks
- Router identity inventory
- Wireless interface discovery through `network.wireless status`
- Associated client discovery through per-interface `hostapd.<ifname> get_clients`
- Validated MAC addresses and optional receive/transmit byte counters
- Optional DHCP IPv4 lease enrichment for connected clients (hostname and IP address), with invalid lease data discarded
- Live-source labels only after successful authenticated RPC calls

Wireless discovery is deliberately bounded to 16 active interfaces. Unsupported or unavailable hostapd interfaces are skipped; malformed client identifiers are discarded. DHCP enrichment is best-effort: if the router does not expose `dhcp.ipv4leases`, associated clients are still returned without hostname/IP fields. Lease parsing is bounded and validates MAC and IPv4 values; unspecified, loopback, multicast and limited-broadcast IPv4 addresses are not attached to clients.

## Not yet enabled
- WAN/LAN throughput metrics and historical traffic graphs
- QoS metrics or profile changes
- Client blocking/unblocking
- Configuration writes or firmware changes

The adapter advertises health, inventory, wireless and client read capabilities only. Unsupported writes are rejected.

## Security

- The connection-test route applies a bounded in-process fixed-window throttle of three attempts per 15 minutes per client IP, organization and device tuple. Its key store is capped at 10,000 entries and evicts the least-recently-used active key rather than clearing the entire table. This is a single-instance safeguard only; production multi-instance deployments still require a shared atomic rate-limit store and edge-level protection.

- Ubus responses are streamed with a 1 MiB hard byte limit; oversized or malformed JSON responses are rejected before parsing. This bounds memory use when a router or intermediary returns unexpectedly large payloads.
- Construct only in trusted server code after resolving credentials from a server-side secret store.
- Never accept router URLs, usernames, passwords or credential references from browser input.
- HTTPS is required; URL-embedded credentials, paths, query strings and fragments are rejected.\n- Server-resolved usernames and passwords are bounded in length and reject control characters before any RPC request.
- Keep router management interfaces on a protected management network. Do not expose them publicly.
- RPC requests are bounded by timeout and can be cancelled by the caller.
- Mocked transport tests do not prove that a physical router is connected.


Credential validation also rejects ASCII control characters in both username and password (not just escaped text), with automated tests using actual newline characters. Adapter behavior is still validated against a mocked ubus transport; a physical OpenWrt router has not yet been tested.
