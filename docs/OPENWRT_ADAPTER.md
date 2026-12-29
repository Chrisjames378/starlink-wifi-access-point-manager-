# OpenWrt adapter (read-only foundation)

## Supported
- Authenticated ubus session login
- Read-only system board and system info checks
- Router identity inventory
- Live-source labels only after successful authenticated RPC calls

## Not yet enabled
- Wireless client enumeration
- Traffic counters and QoS metrics
- Client blocking/unblocking
- Configuration writes or firmware changes

The adapter advertises only health and inventory read capabilities. Unsupported writes are rejected.

## Security
- Construct only in trusted server code after resolving credentials from a server-side secret store.
- Never accept router URLs, usernames, passwords or credential references from browser input.
- HTTPS is required; URL-embedded credentials, paths, query strings and fragments are rejected.
- Keep router management interfaces on a protected management network. Do not expose them publicly.
- Mocked transport tests do not prove that a physical router is connected.
