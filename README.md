# SkyLink Command

Starlink & NOAA Satellite Wi-Fi Hotspot Operations Console for New Zealand ground stations (defaulting to Pukekohe: `-37.2033, 174.9036`).

SkyLink Command combines live orbital tracking, weather radar & rain-fade attenuation analytics, interactive 3D/4D WebGL visualization, hotspot guest voucher billing with PDF email dispatch, PayPal Subscriptions, Oppo A6X Android SMS alerts, a 5-bot AI Orchestrator, and one-click documentation exports for **Notion** and **Basecamp**.

---

## Core Capabilities

- **Live Admin Dashboard**: Real-time gateway throughput, latency, rain-fade telemetry, connected client roster, revenue charts, CSV export, and NZ orbital map overview.
- **Satellite Telemetry (2D / 3D / 4D)**:
  - **2D NZ Orbital Map** with RainViewer weather radar playback, campground Wi-Fi signal heatmap overlay, and customizable high-contrast **military night-vision phosphor filters** (`P43 Green`, `P12 Amber`, `Gen-3 White`) with adjustable brightness (`70–160%`), scanline intensity (`0–100%`), and vignette.
  - **3D Earth Globe** (`Three.js` WebGL) showing live sub-satellite points, ground tracks, and station horizon.
  - **4D Spacetime Studio** (`Three.js` WebGL) combining a composite phased-array dish model, orbiting satellite, `T-30m` to `T+60m` altitude-time trajectory ribbons, volumetric rain-fade slab, and elevation-linked RF beam cone.
  - **Tabular AOS / LOS Schedule** and **Polar Sky Plot** for Starlink, NOAA (15/18/19), and custom NORAD TLE satellites.
  - **Automated Proximity Alerts** triggering toast notices, log entries, optional Telegram webhook pushes, and optional **Oppo A6X Android SMS** alerts when a satellite passes within the configured range (`km`) or elevation (`deg`).
- **5-Bot AI Orchestrator (`AI Agents`)**:
  - Multi-provider server-side routing across OpenAI (`gpt-4o → gpt-4.1-mini → gpt-4o-mini`) and Groq (`llama-3.3-70b-versatile → llama-3.1-8b-instant`) with automatic local heuristic fallback when keys are not configured.
  - Specialized tools: `manage_hotspot_access`, `get_satellite_pass_and_weather`, `check_starlink_telemetry`, `broadcast_noaa_alert`, and `send_voucher_dispatch`.
  - Expandable JSON tool traces, multi-turn history, model profile selector, and Audit Log CSV export.
- **Vouchers, Batch Print, PDF Tickets & Email/SMS Dispatch**:
  - Real voucher expiry countdowns and batch printable ticket sheets.
  - Server-side **PDF ticket generation** (`pdf-lib`, `GET /api/dispatch/voucher-pdf`).
  - **Google Email / Resend PDF Dispatch** with automatic base64 PDF ticket attachment upon captive portal purchase or manual resend (`POST /api/dispatch/email`), plus Gmail compose and `mailto:` fallbacks.
  - **NZ-normalized SMS Dispatch** (`POST /api/dispatch/sms`) and **Oppo A6X Android SMS Webhook** (`POST /api/oppo-sms/notify`) for administrator alerts and voucher texting. Zero Twilio dependency.
- **PayPal Subscriptions**: Live Billing API integration (`status`, `create`, `verify`, `webhook`) with Sandbox/Live mode support.
- **Operations Manual, Notion & Basecamp Sync**:
  - Built-in **Manual** tab featuring 3D/4D scientific visual plates, live 4D WebGL studio, chapter search, and printable layout.
  - Direct server-side sync endpoints for **Notion** and **Basecamp**, plus instant Markdown/HTML downloads in `/docs/`.

---

## Project Structure

```text
├── server.ts                          # Express + Vite middleware, API proxies, PDF generator, AI & Docs Sync
├── src/
│   ├── App.tsx                        # Main dashboard shell, state persistence (localStorage), tab routing
│   ├── types.ts                       # Shared TypeScript interfaces
│   ├── data/initialData.ts            # NZ ground stations, defaults, weather code decoder
│   ├── utils/orbital.ts               # SGP4 propagation, Doppler, AOS/LOS pass prediction
│   └── components/
│       ├── Orbital4DViewer.tsx        # Interactive 3D/4D Three.js dish, satellite, rain volume & time scrubber
│       ├── EarthGlobe3D.tsx           # Interactive 3D globe orbital view
│       ├── NzOrbitalMap.tsx           # 2D NZ map, radar playback, heatmap & NVG phosphor filter panel
│       ├── SatelliteTelemetryView.tsx # 2D/3D/4D switcher, pass schedule, Doppler & weather watchlist
│       ├── OperationsManualView.tsx   # Separate in-app Manual, 3D/4D gallery, Notion & Basecamp sync UI
│       ├── AiHybridAgentView.tsx      # 5-bot AI orchestrator console & tool trace inspector
│       ├── QrVoucherModal.tsx         # Tabbed QR/PDF, SMS (incl. Oppo A6X), and Google Email/Resend modal
│       ├── PayPalSubscriptionsPanel.tsx
│       ├── BatchVoucherPrintModal.tsx
│       ├── PolarSkyPlot.tsx
│       └── SatellitePassScheduleTable.tsx
├── MANUAL.md                          # Standalone Operations Manual
├── docs/
│   ├── NOTION_IMPORT.md               # Notion-ready import package
│   └── BASECAMP_IMPORT.md             # Basecamp-ready doc/message package
└── .env.example                       # Server-side environment variable template (no secrets)
```

---

## Environment Variables (Server-Side Only)

Copy `.env.example` to your platform secrets manager or local `.env` file. Never place private keys in `VITE_*` variables or client code.

| Variable | Purpose |
| :--- | :--- |
| `OPENAI_API_KEY` | OpenAI multi-tool orchestration & reasoning |
| `GROQ_API_KEY` | Groq low-latency triage & failover |
| `PAYPAL_ENV` | `sandbox` or `live` |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | PayPal Billing API auth & webhook verification |
| `PAYPAL_PLAN_WEEKLY_STARTER`, `PAYPAL_PLAN_WEEKLY`, `PAYPAL_PLAN_MONTHLY_SOLO`, `PAYPAL_PLAN_MONTHLY_CAMPER`, `PAYPAL_PLAN_MONTHLY_FAMILY` | PayPal subscription plan IDs ($8/wk, $12/wk, $25/mo, $39/mo, $59/mo NZD) |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | Oppo A6X Android SMS Gateway / MacroDroid / Tasker HTTPS webhook |
| `ADMIN_ALERT_PHONES`, `OPPO_DEVICE_LABEL` | Default admin NZ alert recipients & device label (`Oppo A6X`) |
| `RESEND_API_KEY`, `EMAIL_FROM` | Automated formatted PDF voucher email dispatch via Resend |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET` | Telegram bot alert webhook & broadcast |
| `DISCORD_WEBHOOK_URL` | Discord alert webhook |
| `NOTION_API_KEY`, `NOTION_PARENT_PAGE_ID` | Direct Notion page creation (`POST /api/docs/notion/sync`) |
| `BASECAMP_ACCESS_TOKEN`, `BASECAMP_ACCOUNT_ID`, `BASECAMP_PROJECT_ID`, `BASECAMP_USER_AGENT` | Direct Basecamp message posting (`POST /api/docs/basecamp/sync`) |

---

## Key API Routes

| Method & Route | Description |
| :--- | :--- |
| `GET /api/health` | Service readiness & integration summary |
| `GET /api/satellites/tles` | CelesTrak TLE fetch with labeled fallback |
| `GET /api/weather/station` & `/api/weather/grid` | Open-Meteo station & NZ grid weather |
| `GET /api/radar/manifest` | RainViewer radar animation frames |
| `GET /api/dispatch/status` | SMS, Email, Oppo A6X, and native link readiness |
| `GET /api/dispatch/voucher-pdf` | Generates downloadable `skylink-voucher-<code>.pdf` |
| `POST /api/dispatch/sms` | NZ-normalized SMS relay or `sms:` fallback |
| `POST /api/dispatch/email` | Resend email dispatch with base64 PDF attachment or Gmail/`mailto:` fallback |
| `GET /api/oppo-sms/status` & `POST /api/oppo-sms/notify` | Oppo A6X Android SMS notification webhook (`recipients`, `phones`, or `to`) |
| `GET /api/paypal/status` & `POST /api/paypal/subscriptions/*` | Live PayPal Subscriptions API |
| `GET /api/ai/status` & `POST /api/ai/hybrid` | 5-bot AI Orchestrator with OpenAI/Groq failover |
| `GET /api/docs/status` | Notion, Basecamp, and local doc bundle status |
| `GET /api/docs/bundle?id=readme\|manual\|notion\|basecamp&format=md\|html&download=1` | Export clean Markdown or HTML documentation |
| `POST /api/docs/notion/sync` | Push documentation directly to Notion |
| `POST /api/docs/basecamp/sync` | Push documentation directly to Basecamp Message Board |

---

## Local Development & Build

```bash
npm install
npm run dev       # Starts Express + Vite on http://localhost:3000
npm run lint      # Runs TypeScript type checking (tsc --noEmit)
npm run build     # Builds production frontend bundle
npm start         # Runs server.ts
```

> Local app records (devices, vouchers, transactions, QoS preferences, NVG phosphor settings, and alert thresholds) persist in browser `localStorage` so the dashboard remains fast and usable offline.
