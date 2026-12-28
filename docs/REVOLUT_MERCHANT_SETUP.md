# Revolut Merchant integration — SkyLink

## Status
- Provider selected: Revolut Merchant API.
- Environment defaults to Sandbox.
- Checkout is disabled unless `REVOLUT_CHECKOUT_ENABLED=true`.
- Live mode additionally requires `REVOLUT_LIVE_PAYMENTS_APPROVED=true`.
- No live credentials are present in this repository.
- Webhook verification uses Revolut's HMAC-SHA256 signature and 5-minute timestamp tolerance.
- Webhook handling intentionally returns HTTP 503 after successful signature verification until the dedicated Supabase event store is connected. This prevents payment events being silently acknowledged and lost.
- No subscription entitlement is activated by this integration yet.

## Configuration
Set these values in the hosting provider's server-side secret manager:
- `REVOLUT_ENV=sandbox`
- `REVOLUT_MERCHANT_API_KEY`
- `REVOLUT_WEBHOOK_SIGNING_SECRET`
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
- `POST /api/revolut/webhook`: validates timestamp and signature, then fails closed until durable idempotent event processing is wired to Supabase.

## Next release gates
1. Connect a dedicated SkyLink Supabase project and apply the migrations.
2. Persist verified webhook event IDs with a unique constraint and process events transactionally.
3. Retrieve each order from Revolut before granting access; verify amount, currency, order reference and customer ownership.
4. Implement subscription creation and lifecycle reconciliation. Do not assume all requested cadences are available until verified in the Merchant account/API.
5. Add authenticated customer checkout and rate limiting.
6. Test all payment and webhook cases in Sandbox before requesting approval for Production.

Official references:
- https://developer.revolut.com/docs/api/merchant
- https://developer.revolut.com/docs/guides/merchant/test-and-go-live/set-up-sandbox
- https://developer.revolut.com/docs/guides/merchant/monitor-and-observe/webhooks/verify-the-payload-signature
