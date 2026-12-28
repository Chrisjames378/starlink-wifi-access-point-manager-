# Secrets, AI Studio and PayPal deployment checklist

This document contains **variable names only**. Never commit real credentials, tokens, webhook secrets, phone numbers, or private URLs to GitHub.

## Current repository configuration

The repository already contains `.env.example`. It is a template with empty placeholders, not proof that any credential has been configured. Add real values only in the hosting platform's encrypted environment/secrets manager.

## Secret inventory

| Variable | Purpose | Required for |
|---|---|---|
| `OPENAI_API_KEY` | OpenAI server-side model access | OpenAI AI agents |
| `GROQ_API_KEY` | Groq server-side model access | Groq AI agents |
| `PAYPAL_CLIENT_ID` | PayPal REST application ID | PayPal subscriptions |
| `PAYPAL_CLIENT_SECRET` | PayPal REST application secret | PayPal subscriptions |
| `PAYPAL_WEBHOOK_ID` | PayPal webhook verification ID | Verified subscription events |
| `PAYPAL_PLAN_WEEKLY` | Weekly PayPal plan ID | Weekly plan |
| `PAYPAL_PLAN_MONTHLY_CAMPER` | Camper monthly plan ID | Camper plan |
| `PAYPAL_PLAN_MONTHLY_FAMILY` | Family monthly plan ID | Family plan |
| `SMS_WEBHOOK_URL` | Android SMS gateway endpoint | SMS dispatch |
| `SMS_WEBHOOK_TOKEN` | SMS gateway authentication token | Authenticated SMS dispatch |
| `ADMIN_ALERT_PHONES` | Administrator alert recipients | SMS alerts |
| `RESEND_API_KEY` | Resend email API key | Automated email dispatch |
| `EMAIL_FROM` | Verified sender address | Automated email dispatch |
| `TELEGRAM_BOT_TOKEN` | Telegram bot credential | Telegram alerts |
| `TELEGRAM_CHAT_ID` | Telegram destination | Telegram alerts |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram webhook verification | Telegram webhook |
| `DISCORD_WEBHOOK_URL` | Discord webhook endpoint | Discord alerts |
| `NOTION_API_KEY` | Notion integration token | Notion documentation sync |
| `NOTION_PARENT_PAGE_ID` | Destination Notion page | Notion documentation sync |
| `BASECAMP_ACCESS_TOKEN` | Basecamp API token | Basecamp sync |
| `BASECAMP_ACCOUNT_ID` | Basecamp account identifier | Basecamp sync |
| `BASECAMP_PROJECT_ID` | Basecamp project identifier | Basecamp sync |
| `BASECAMP_USER_AGENT` | API client identification | Basecamp sync |

Non-secret settings already in `.env.example`: `PAYPAL_ENV` (must be `live` only after live credentials and plans are verified), `OPPO_DEVICE_LABEL`, `BASECAMP_USER_AGENT`, and `APP_URL`. Do not treat these as credentials.

## Where to configure

1. In the deployment environment actually serving this application, open its encrypted **Environment Variables / Secrets** settings.
2. Add each variable name exactly as listed above, with the real value copied directly from its provider. Do not paste values into GitHub, source files, chat, Notion, or screenshots.
3. Save the values and trigger a deployment only after confirming the target service and environment.
4. Use the application's server-side integration status endpoints to verify readiness. A configured key should be reported as present/absent only; never return the value to the browser.
5. Rotate any credential that has ever been committed or exposed.

**AI Studio note:** Google AI Studio's secret settings are separate from GitHub and Render. This repository currently has no verified AI Studio deployment connection, so adding a name to this file does not add a secret to AI Studio. Configure secrets in the actual AI Studio app/deployment's Secrets panel if that is where this app is hosted; otherwise use the hosting provider's secret manager.

## PayPal live-subscription release gate

The README documents PayPal subscription endpoints, but this is not evidence that live billing is configured or tested. Before switching `PAYPAL_ENV=live`:

- Obtain the live REST app Client ID and Client Secret from the PayPal business account.
- Create/confirm the live subscription plans and enter their real plan IDs.
- Register the live webhook URL in PayPal and enter its webhook ID.
- Confirm the server validates webhook signatures and subscription state server-side.
- Test create, approve, capture/activate, cancel, and webhook flows in Sandbox first.
- Verify pricing, currency, terms, refund/cancellation handling, and customer-facing disclosures.
- Obtain explicit approval before enabling live charges.

Do not put PayPal secrets in client-side `VITE_*` variables. Do not enable live billing with blank or sandbox credentials.

## Verified integration status at the time this checklist was created

- GitHub: repository is accessible; `.env.example` exists and contains empty placeholders.
- Render: the connected Render workspace returned no services, so there is no service on which to verify or set environment variables yet.
- AI Studio: no connected AI Studio secret manager or deployment was available to inspect.
- PayPal: no live credentials, live plan IDs, webhook ID, or live subscription verification were supplied or verified.
- Notion: this checklist is documentation only; it does not store credentials.

Status must be rechecked in each provider dashboard. Never infer that a secret is configured from the presence of its variable name in this document.
