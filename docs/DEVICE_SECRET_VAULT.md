# SkyLink encrypted device credential vault

## Status

The AES-256-GCM encryption primitive, server-environment keyring loader, encrypted Supabase reader and database storage contract are implemented as development foundations. The migration is committed but **not applied**. No credential entry endpoint or physical router connection is enabled yet.

## Encryption contract

- AES-256-GCM with a fresh 96-bit nonce for every encryption.
- A 256-bit key is selected by a non-secret key version label.
- Authenticated additional data binds ciphertext to the organisation UUID, device UUID, OpenWrt vendor and credential-reference UUID.
- The encrypted payload contains only the HTTPS router origin, username and password.
- Decryption fails closed for wrong keys, altered ciphertext/tag, or any tenant/device/reference mismatch.
- Keyrings retain previous key versions for decryption while new writes use the active version.

## Runtime configuration

Provide a random 32-byte key as base64 in the server's secret manager. Decode it to exactly 32 bytes before supplying it to the encryption module. Keep the active version label separate from key material. Store old version keys until all records have been re-encrypted. Never commit keys, place them in VITE_ variables, send them to the browser, or log plaintext credentials.

Recommended environment contract (not wired into the server yet):

- DEVICE_SECRET_ACTIVE_KEY_VERSION=v1
- DEVICE_SECRET_KEY_V1=[base64-encoded 32-byte key]

Generate keys in a trusted secret manager or offline secure environment; do not use a repository default or shared sample key.

## Database contract

skylink_device_secrets stores only ciphertext, nonce, authentication tag and key version. The service-role-only RPC atomically stores or rotates a credential reference, updates the device's opaque credential_ref, and records an audit event. RLS is enabled and browser roles have no table privileges.

## Remaining work before router onboarding

1. Add a server-side keyring loader and encrypted DeviceSecretStore implementation.
2. Add an authenticated credential registration/rotation endpoint with network:manage checks and request throttling.
3. Ensure device list and API serializers expose only a boolean credential-configured state, never vault fields.
4. Add route-level tests and test against the dedicated SkyLink Supabase schema after owner-approved migration.
5. Connect a physical OpenWrt test router over a secure, reachable management path before claiming live integration.

Router credentials remain read-only and no router write/control operation is enabled.
