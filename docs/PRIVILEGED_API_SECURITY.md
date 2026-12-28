# SkyLink privileged API protection

Privileged operational endpoints require a server-side bearer secret named ADMIN_API_TOKEN.

## Configuration
- Generate a random secret of at least 32 characters.
- Store it only in the hosting provider's server-side secret manager.
- Never add it to a VITE_ variable, frontend bundle, browser storage, repository, or customer device.
- Requests must use Authorization: Bearer followed by the secret.

If the secret is missing or shorter than 32 characters, protected routes return HTTP 503 and remain disabled. Missing or invalid request credentials return HTTP 401. Comparisons use Node's timing-safe byte comparison after checking equal lengths.

## Protected routes
- Bot broadcast and Telegram alert dispatch.
- Voucher PDF generation and SMS/email dispatch.
- Oppo SMS notification relay.
- Legacy PayPal subscription create/verify endpoints.
- Notion/Basecamp sync and private documentation bundle retrieval.

Provider webhooks are not covered by this admin middleware; they must use their own provider signature/secret verification.

## Important limitation
This is a server-to-server emergency gate, not customer login or tenant authorization. Do not expose the secret in the web app. The customer-facing admin experience must be implemented with Supabase Auth and organization-role checks before these operations are enabled from the browser. Keep privileged routes disabled until that flow exists and has been tested.
