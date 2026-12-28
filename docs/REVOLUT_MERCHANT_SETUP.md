# Revolut Merchant integration — SkyLink

## Status
- Provider selected: Revolut Merchant API.
- Environment defaults to Sandbox.
- Checkout is disabled unless `REVOLUT_CHECKOUT_ENABLED=true`.
- Live mode additionally requires `REVOLUT_LIVE_PAYMENTS_APPROVED=true`.
- No live credentials are present in this repository.
- Webhook verification uses Revolut's HMAC-SHA256 signature and 5-minute timestamp tolerance.
- Verified webhooks are persisted to `skylink_revolut_events` through the Supabase REST API using the server-only service-role key. Unique provider event IDs make delivery idempotent. If persistence is unavailable, the handler returns HTTP 503 so Revolut can retry.
- No subscription entitlement is activated by this integration yet.

## Configuration
Set these values in the hosting provider's server-side secret manager:
- `REVOLUT_ENV=sandbox`
- `REVOLUT_MERCHANT_API_KEY`
- `REVOLUT_WEBHOOK_SIGNING_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side secret only)
- `REVOLUT_CHECKOUT_ENABLED=false` initially
- `REVOLUT_API_VERSION=2026-10-06`
- `REVOLUT_PLAN_DAILY_NZD`
- `REVOLUT_PLAN_WEEKLY_NZD`
- `REVOLUT_PLAN_MONTHLY_NZD`
- `REVOLUT_PLAN_SIX_MONTH_NZD`
- `REVOLUT_PLAN_YEARLY_NZD`

Plan prices are deliberately not guessed. Only configured plan codes are accepted. Amounts are calculated server-side in NZD cents; the browser cannot set the payment amount or redirect URL.

## Endpoints
- `GET /api/revolut/status`: safe configuration status; never returns credentials.
- `POST /api/revolut/orders`: creates a sandbox/approved-mode order for a configured plan code.
- `POST /api/revolut/webhook`: validates timestamp and signature, then durably records the event in Supabase; duplicate event deliveries are acknowledged without duplicate rows.

## Next release gates
1. Connect a dedicated SkyLink Supabase project and apply the migrations.
2. Implement a transactional reconciliation worker that retrieves each order from Revolut and verifies amount, currency, order reference and customer ownership before any access is granted.
3. Implement subscription creation and lifecycle reconciliation. Do not assume all requested cadences are available until verified in the Merchant account/API.
4. Add authenticated customer checkout and rate limiting.
5. Test all payment and webhook cases in Sandbox before requesting approval for Production.

Official references:
- https://developer.revolut.com/docs/api/merchant
- https://developer.revolut.com/docs/guides/merchant/test-and-go-live/set-up-sandbox
- https://developer.revolut.com/docs/guides/merchant/monitor-and-observe/webhooks/verify-the-payload-signature
