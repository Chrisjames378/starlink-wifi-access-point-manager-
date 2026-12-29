# OpenWrt adapter (read-only foundation)

## Supported
- Authenticated ubus session login
- Read-only system board and system info checks
- Router identity inventory
- Wireless interface discovery through `network.wireless status`
- Associated client discovery through per-interface `hostapd.<ifname> get_clients`
- Validated MAC addresses and optional receive/transmit byte counters
- Live-source labels only after successful authenticated RPC calls

Wireless discovery is deliberately bounded to 16 active interfaces. Unsupported or unavailable hostapd interfaces are skipped; malformed client identifiers are discarded. Client records do not currently include DHCP hostname or IP enrichment.

## Not yet enabled
- WAN/LAN throughput metrics and historical traffic graphs
- QoS metrics or profile changes
- Client blocking/unblocking
- Configuration writes or firmware changes

The adapter advertises health, inventory, wireless and client read capabilities only. Unsupported writes are rejected.

## Security
- Construct only in trusted server code after resolving credentials from a server-side secret store.
- Never accept router URLs, usernames, passwords or credential references from browser input.
- HTTPS is required; URL-embedded credentials, paths, query strings and fragments are rejected.
- Keep router management interfaces on a protected management network. Do not expose them publicly.
- RPC requests are bounded by timeout and can be cancelled by the caller.
- Mocked transport tests do not prove that a physical router is connected.
