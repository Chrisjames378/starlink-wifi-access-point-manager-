# SkyLink Command — Operations Manual

**Version:** Operational Edition · **Primary Ground Station:** Pukekohe, New Zealand (`-37.2033, 174.9036`)

This standalone manual covers daily hotspot administration, Starlink dish & QoS monitoring, 2D/3D/4D satellite and rain-fade tracking, military night-vision radar filters, Oppo A6X Android SMS alerting, PDF email voucher ticketing, PayPal Subscriptions, the 5-bot AI Orchestrator, and Notion/Basecamp documentation syncing.

---

## Chapter 1 — System Architecture & 3D Hardware Overview

SkyLink Command operates as a unified Express + React telemetry workstation running on port `3000`:

1. **Client Workspace (`src/`)** — Responsive single-page dashboard persisting devices, vouchers, transactions, QoS policies, NVG filter preferences, and alert thresholds in `localStorage`.
2. **Server Relay (`server.ts`)** — Keeps all private credentials server-side (`process.env`), proxies CelesTrak TLE, Open-Meteo, RainViewer, NOAA SWPC, PayPal, Resend, Telegram, Discord, OpenAI, Groq, Oppo A6X SMS webhooks, Notion, and Basecamp.
3. **PDF Ticket Engine (`pdf-lib`)** — Generates branded A6 portrait PDF access tickets on demand at `/api/dispatch/voucher-pdf` and attaches them automatically to Resend emails.

### Visual Reference Plates (Available in the in-app Manual tab)
- **4D Orbital Pass Corridor over NZ**: Curved altitude-time trajectories above North and South Island terrain with Tasman storm context.
- **3D Phased-Array Dish Cutaway**: Internal RF patch array PCB, aluminum thermal sink, motorized elevation yoke, waterproof cable gland, and PoE housing.
- **4D Weather Radar Voxel Cube**: Stacked horizontal precipitation slices intersected by an inclined satellite RF beam illustrating rain-fade attenuation.
- **3D Campground Mesh Coverage**: Multi-zone Wi-Fi coverage domes around a central Starlink mast lodge, cabins, and motorhome bays.
- **3D AI Orchestrator Topology**: Central routing hub linked to five specialized tool modules.

---

## Chapter 2 — Satellite Tracking, 3D Globe & 4D Spacetime Studio

Open **Satellites** and switch cleanly between three visual modes:

- **2D Map**: High-contrast New Zealand coastline, live satellite tracks, RainViewer weather radar frame playback, campground Wi-Fi heatmap overlay, and the **NVG Phosphor Filter** bar.
- **3D Globe**: Interactive WebGL Earth showing live satellite altitude, ground track geometry, and horizon lines over New Zealand.
- **4D Studio**: Real-time Three.js simulation featuring:
  - Grounded phased-array dish terminal assembly (concrete pad, tripod, mast, yoke, dish panel, RF rim).
  - Orbiting satellite mesh linked to a dynamic RF beam cone whose color tracks elevation/rain-fade risk.
  - Past/future **spacetime trajectory ribbon** spanning `T-30m` to `T+60m`.
  - Translucent **4D volumetric rain-fade cloud slab** positioned above the ground station.
  - **Collapsible Bottom Control Dock** with `Play/Pause 4D`, time offset scrubber, view presets (`Dish`, `Orbit 4D`, `Top-Down`), layer toggles, and `Hide Controls` (`H`).

### Military Night-Vision (NVG) Phosphor Controls
When `Night Vision` map palette is active in the 2D orbital map, click **Filter** in the toolbar to configure:
- **Phosphor Type**: `P43 Green`, `P12 Amber`, or `Gen-3 White`.
- **Brightness**: `70%` to `160%`.
- **Scanline Intensity**: `0%` to `100%`.
- **Edge Vignette**: Toggle on/off for low-light field operation.

Settings persist automatically in browser storage.

---

## Chapter 3 — Automated Alerts & Oppo A6X Android SMS Setup

SkyLink Command triggers automated proximity alerts when any tracked satellite enters the configured **Range (`km`)** or **Elevation (`deg`)** threshold over the selected NZ ground station.

### Configuring Oppo A6X Android SMS Webhook
1. Install **MacroDroid**, **Tasker**, or an Android HTTPS SMS Gateway app on the **Oppo A6X** device.
2. Create an HTTP POST trigger macro that reads JSON fields: `to`, `message`, `priority`, `kind`, and `device`, then sends an SMS via the phone SIM.
3. Add these **server-side secrets** (never in client code):
   - `SMS_WEBHOOK_URL`: HTTPS endpoint on the Oppo A6X gateway
   - `SMS_WEBHOOK_TOKEN`: Optional Bearer token checked by the macro
   - `ADMIN_ALERT_PHONES`: Comma-separated NZ mobile numbers (e.g. `+64211234567,+64225551234`)
   - `OPPO_DEVICE_LABEL`: Optional display name (defaults to `Oppo A6X`)
4. In the app, open **VoWiFi → Oppo A6X Android SMS**:
   - Confirm webhook status badge.
   - Toggle **Oppo A6X Auto-SMS Alerts** on.
   - Add or override admin alert phone numbers if needed.
   - Click **Send Test Oppo A6X SMS** to verify end-to-end delivery.

> **Security Note**: Without `SMS_WEBHOOK_URL` set, the server never fabricates delivery. It returns `status: "not_configured"` along with a ready `sms:` deep-link for one-tap manual sending.

---

## Chapter 4 — Guest Vouchers, PDF Tickets & Google Email (Resend)

### Manual Dispatch (`Vouchers → QR / SMS / Email`)
1. **QR & PDF Tab**: Show the scannable QR code on screen or click **Download Formatted PDF Ticket** (`/api/dispatch/voucher-pdf?code=...&duration=...&price=...`).
2. **SMS Tab**: Enter a New Zealand number (`021…` automatically normalizes to `+6421…`), dispatch via configured webhook or native `sms:` app, or click **Notify Admin Phones (Oppo A6X SMS)**.
3. **Google Email Tab**:
   - **Send Formatted PDF via Resend** attaches `skylink-voucher-<code>.pdf` directly as a base64 attachment when `RESEND_API_KEY` and `EMAIL_FROM` are configured.
   - **Open in Gmail** launches a pre-filled Gmail compose draft.
   - **Download PDF**, **Mail App**, and **Copy Text** work immediately with zero API keys.

### Automatic PDF Receipt on Captive Portal Purchase
1. Guest switches to **Portal**, enters device name, selects a plan, and optionally enters their **Receipt Email**.
2. Upon checkout, the app generates a voucher code, logs it to **Vouchers**, and calls `POST /api/dispatch/email` with `attachPdf: true`.
3. The connected confirmation card displays exact delivery status (`emailed`, `ready_for_device`, or `unreachable`).

---

## Chapter 5 — PayPal Subscriptions (5 NZD Tiers)

1. Configure `PAYPAL_ENV` (`sandbox` or `live`), `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, and the 5 plan IDs in server secrets:
   - `PAYPAL_PLAN_WEEKLY_STARTER` — Weekly Starter (`$8 NZD / week`, 1 device)
   - `PAYPAL_PLAN_WEEKLY` — Weekly Unlimited (`$12 NZD / week`, 1–2 devices)
   - `PAYPAL_PLAN_MONTHLY_SOLO` — Monthly Solo (`$25 NZD / month`, 2 devices)
   - `PAYPAL_PLAN_MONTHLY_CAMPER` — Monthly Camper (`$39 NZD / month`, 4 devices)
   - `PAYPAL_PLAN_MONTHLY_FAMILY` — Monthly Family & Pro (`$59 NZD / month`, up to 8 devices)
2. Open **PayPal** to inspect readiness, create live billing agreements, verify subscription status, view Est. MRR & ARR, export subscriptions CSV, and track recurring revenue alongside one-time voucher sales.
3. Point PayPal's webhook listener to `POST /api/paypal/webhook`.

---

## Chapter 6 — 5-Bot Central AI Orchestrator (`AI Agents`)

| Bot / Tool | Responsibility |
| :--- | :--- |
| `manage_hotspot_access` | Balance checks, voucher/PayPal payment verification, MAC unlock/revoke |
| `get_satellite_pass_and_weather` | TLE pass windows & NOAA SWPC Kp-index geomagnetic alerts (defaults to Pukekohe) |
| `check_starlink_telemetry` | Dish latency, packet loss, obstruction %, SNR, and QoS throttling inspection |
| `broadcast_noaa_alert` | Latest NOAA weather image URL & Telegram/Discord alert pushes |
| `send_voucher_dispatch` | NZ-normalized SMS or formatted email voucher preparation |

**Failover Order**: OpenAI (`gpt-4o → gpt-4.1-mini → gpt-4o-mini`) and Groq (`llama-3.3-70b-versatile → llama-3.1-8b-instant`). If neither key is set, the server falls back transparently to its local heuristic router so operators never encounter dead requests.

---

## Chapter 7 — Notion & Basecamp Documentation Sync

You can publish this entire documentation suite into **Notion** and **Basecamp** in two ways:

### Option A — Instant Download / Import (Zero API Keys)
- **Notion**: Click **Download Notion Package (`SKYLINK_NOTION_IMPORT.md`)** in the **Manual** tab, then in Notion go to `Settings → Import → Markdown` and upload the file.
- **Basecamp**: Click **Download Basecamp HTML (`SKYLINK_BASECAMP_IMPORT.html`)** in the **Manual** tab (or copy Markdown), then paste it into a Basecamp **Doc** or **Message Board** post.

### Option B — Automated Server-Side Sync
Add these server-side environment variables:
- **Notion**: `NOTION_API_KEY` (internal integration token shared with the parent page) and `NOTION_PARENT_PAGE_ID`.
- **Basecamp**: `BASECAMP_ACCESS_TOKEN`, `BASECAMP_ACCOUNT_ID`, `BASECAMP_PROJECT_ID`, and `BASECAMP_USER_AGENT`.

Then click **Push to Notion** or **Push to Basecamp** in **Manual → Workspace Sync**.

---

## Chapter 8 — Routine Operations & Troubleshooting Checklist

- **Daily**: Confirm green health readout in **AI Agents**, review NZ rain-fade watchlist in **Satellites**, check Oppo A6X SMS test status if expecting weather fronts.
- **Weekly**: Export historical telemetry CSV (**Live Admin**) and AI Audit Log CSV (**AI Agents**), print backup voucher batch sheets (**Vouchers → Batch Print**), and archive expired vouchers.
- **If an SMS or Email doesn't send**: Check `GET /api/dispatch/status` and verify server env keys (`SMS_WEBHOOK_URL`, `RESEND_API_KEY`, `EMAIL_FROM`). Confirm NZ mobile numbers start with `02…` or `+642…`.
- **If Telegram returns HTTP 401**: Regenerate the bot token in `@BotFather`, update `TELEGRAM_BOT_TOKEN`, and restart the server.
- **If 3D/4D viewport looks flat on an older device**: Software WebGL automatically caps pixel ratio at `1.0` and paces redraws to stay responsive while preserving full scene content. Use the **4D Rendered Plates** gallery below the studio anytime.
