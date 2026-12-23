# SkyLink Command — Basecamp Project Brief & Operations Update

Ready to post directly to a Basecamp **Message Board** or **Docs & Files** entry, or push automatically via `POST /api/docs/basecamp/sync` when `BASECAMP_ACCESS_TOKEN`, `BASECAMP_ACCOUNT_ID`, and `BASECAMP_PROJECT_ID` are configured.

---

## Project Summary

SkyLink Command is a Starlink & NOAA Satellite Wi-Fi Hotspot operations dashboard tailored for New Zealand ground stations (defaulting to Pukekohe: `-37.2033, 174.9036`). It unifies live satellite tracking, weather radar & rain-fade analytics, interactive 3D/4D WebGL visualization, voucher billing with PDF email dispatch, PayPal Subscriptions, Oppo A6X Android SMS alerts, and a 5-bot AI Orchestrator.

---

## What Is Included in This Build

- **Live Admin & Analytics**: Throughput, latency, rain-fade history, CSV telemetry export, revenue breakdowns, and real voucher expiry timers.
- **2D / 3D / 4D Satellite Views**:
  - 2D NZ orbital map with RainViewer radar playback, campground Wi-Fi signal heatmap, and military night-vision phosphor filters (`P43 Green`, `P12 Amber`, `Gen-3 White`, adjustable brightness & scanlines).
  - 3D Earth globe (`Three.js`).
  - Interactive 4D Spacetime Studio (`Three.js`) with phased-array dish model, orbiting satellite, `T-30m` to `T+60m` trajectory ribbon, volumetric rain-fade slab, and RF beam cone.
  - Five scientific 3D/4D visual reference plates inside the standalone Operations Manual tab.
- **Oppo A6X Android SMS Webhook**: Instant SMS alerts to administrator NZ phones for critical satellite passes and newly issued guest vouchers.
- **PDF Tickets & Google Email (Resend)**: Formatted PDF voucher downloads plus automatic base64 PDF email delivery via Resend and Gmail compose fallback (Twilio completely removed).
- **PayPal Subscriptions**: Live Billing API routes (`create`, `verify`, `webhook`) supporting Sandbox and Live environments.
- **5-Bot AI Orchestrator**: OpenAI and Groq multi-model failover with local heuristic fallback, JSON tool traces, and Audit Log CSV export.
- **Standalone Manual & Docs Sync**: Dedicated **Manual** tab in the app, `README.md`, `MANUAL.md`, and Notion/Basecamp export & sync APIs.

---

## Action Items / Deployment To-Dos

- Configure `SMS_WEBHOOK_URL` and `ADMIN_ALERT_PHONES` in server secrets to activate live Oppo A6X SMS texting.
- Configure `RESEND_API_KEY` and `EMAIL_FROM` in server secrets for automated PDF voucher emails.
- Configure PayPal Billing API keys and Plan IDs (`sandbox` first, then `live`).
- Regenerate `TELEGRAM_BOT_TOKEN` if receiving HTTP `401` on Telegram broadcast tests.
- Optionally configure `NOTION_API_KEY` + `NOTION_PARENT_PAGE_ID` and Basecamp API tokens for one-click automated doc publishing.

---

## Support & Reference Docs

- Repository `README.md` — Architecture, environment variables, API endpoints
- Repository `MANUAL.md` — Step-by-step operator manual
- Repository `docs/NOTION_IMPORT.md` — Notion import package
- In-app **Manual** tab — Interactive 4D studio, 3D/4D plate gallery, printable guide, and sync controls
