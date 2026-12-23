# SkyLink Command — Notion Workspace Package

> Ready to import directly into Notion via **Settings → Import → Markdown**, or pushed automatically via `POST /api/docs/notion/sync` when `NOTION_API_KEY` and `NOTION_PARENT_PAGE_ID` are set.

---

## Executive Overview

- **Product:** SkyLink Command — Starlink & NOAA Satellite Wi-Fi Hotspot Operations Console
- **Default Ground Station:** Pukekohe, New Zealand (`-37.2033, 174.9036`)
- **Stack:** React 19, Vite, Tailwind CSS v4, Express (`server.ts`), Three.js (3D/4D WebGL), `pdf-lib`, `satellite.js`
- **Persistence:** Browser `localStorage` for operator records + stateless server proxy routes for all external integrations
- **Security Posture:** Zero API keys or tokens in client code; Twilio fully removed

---

## Feature Inventory & Status

- **Live Admin Dashboard** — Throughput, latency, rain-fade charts, connected devices, voucher revenue analytics, CSV export
- **Satellite Tracking (2D / 3D / 4D)** — RainViewer radar playback, campground Wi-Fi signal heatmap, AOS/LOS tabular schedule, Polar Sky Plot
- **Military NVG Phosphor Filters** — Selectable `P43 Green`, `P12 Amber`, `Gen-3 White`, brightness `70–160%`, scanline intensity `0–100%`, vignette toggle
- **Interactive 4D WebGL Studio** — Composite phased-array dish model, orbiting satellite, `T-30m` to `T+60m` spacetime trajectory ribbon, volumetric rain-fade slab, RF beam cone
- **3D/4D Visual Reference Plates** — NZ 4D orbital corridor, dish cutaway, 4D weather radar cube, campground mesh heatmap, AI orchestrator topology
- **Oppo A6X Android SMS Notifications** — Server-side webhook (`POST /api/oppo-sms/notify`) for instant guest voucher texts & satellite pass warnings
- **PDF Voucher Tickets & Resend Google Email** — Branded PDF download (`/api/dispatch/voucher-pdf`), base64 PDF attachment via Resend (`POST /api/dispatch/email`), Gmail compose & `mailto:` fallbacks, automatic captive portal receipt emails
- **PayPal Subscriptions** — Live Billing API (`create`, `verify`, `webhook`) in Sandbox/Live modes
- **5-Bot AI Orchestrator** — OpenAI & Groq failover with local heuristic fallback, tool traces, and Audit Log CSV export
- **Operations Manual & Sync** — Standalone `MANUAL.md`, in-app Manual tab, Notion & Basecamp sync routes

---

## Setup Checklist (Server Environment Secrets)

- [ ] `OPENAI_API_KEY` (optional OpenAI orchestrator model)
- [ ] `GROQ_API_KEY` (optional Groq fast-routing model)
- [ ] `PAYPAL_ENV`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`
- [ ] `PAYPAL_PLAN_WEEKLY_STARTER` ($8/wk), `PAYPAL_PLAN_WEEKLY` ($12/wk), `PAYPAL_PLAN_MONTHLY_SOLO` ($25/mo), `PAYPAL_PLAN_MONTHLY_CAMPER` ($39/mo), `PAYPAL_PLAN_MONTHLY_FAMILY` ($59/mo)
- [ ] `SMS_WEBHOOK_URL` & `SMS_WEBHOOK_TOKEN` (Oppo A6X Android SMS Gateway / MacroDroid / Tasker)
- [ ] `ADMIN_ALERT_PHONES` (comma-separated NZ numbers) & `OPPO_DEVICE_LABEL=Oppo A6X`
- [ ] `RESEND_API_KEY` & `EMAIL_FROM` (automatic formatted PDF voucher emails)
- [ ] `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, `DISCORD_WEBHOOK_URL`
- [ ] `NOTION_API_KEY` & `NOTION_PARENT_PAGE_ID`
- [ ] `BASECAMP_ACCESS_TOKEN`, `BASECAMP_ACCOUNT_ID`, `BASECAMP_PROJECT_ID`, `BASECAMP_USER_AGENT`

---

## 5-Bot AI Orchestrator Reference

- `manage_hotspot_access` — Balance checks, payment confirmation, MAC unlock/revoke
- `get_satellite_pass_and_weather` — CelesTrak TLE passes & NOAA SWPC Kp-index alerts
- `check_starlink_telemetry` — Dish latency, packet loss, obstruction %, SNR, QoS throttling
- `broadcast_noaa_alert` — NOAA weather imagery & Telegram/Discord warnings
- `send_voucher_dispatch` — NZ-normalized SMS or formatted email voucher delivery

---

## Runbook: Quick Commands

- `npm run dev` — Launch full-stack dev server on port `3000`
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npm run build` — Build production bundle
- `GET /api/health` — Verify live server status
- `GET /api/oppo-sms/status` — Verify Oppo A6X webhook readiness
- `GET /api/dispatch/voucher-pdf?code=NZ-FREE-WIFI&duration=24%20Hours&guestName=Sam&price=5` — Test PDF ticket generation
- `GET /api/docs/status` — Verify Notion & Basecamp sync status

---

## Related Repository Files

- `README.md` — Technical overview & architecture
- `MANUAL.md` — Complete Operations Manual
- `docs/BASECAMP_IMPORT.md` — Basecamp Message Board / Doc package
