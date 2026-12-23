import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import hero4dOrbitalImg from '../assets/images/hero_4d_orbital_nz_1798016799095.jpg';
import dish3dCutawayImg from '../assets/images/dish_3d_cutaway_1798016799931.jpg';
import weather4dRadarImg from '../assets/images/weather_4d_radar_cube_1798016800656.jpg';
import campground3dHeatmapImg from '../assets/images/campground_3d_heatmap_1798016800624.jpg';
import aiOrchestrator3dImg from '../assets/images/ai_orchestrator_3d_topology_1798016800435.jpg';
import type { DocsSyncStatusPayload, NzStation, ThemeMode } from '../types';
import { Orbital4DViewer } from './Orbital4DViewer';

interface ManualPlate {
  id: string;
  src: string;
  dimension: '3D' | '4D';
  title: string;
  caption: string;
  chapterRef: string;
}

const VISUAL_PLATES: ManualPlate[] = [
  {
    id: 'orbital-4d',
    src: hero4dOrbitalImg,
    dimension: '4D',
    title: 'New Zealand 4D Orbital Corridor',
    caption:
      'Altitude-time trajectories for LEO Starlink and NOAA polar satellites curving above the Tasman Sea storm front and North/South Island relief.',
    chapterRef: 'Chapter 02 · Satellites',
  },
  {
    id: 'dish-3d',
    src: dish3dCutawayImg,
    dimension: '3D',
    title: 'Phased-Array Terminal Cutaway',
    caption:
      'Internal hexagonal RF patch array PCB, aluminum thermal sink, motorized dual-axis elevation yoke, waterproof cable gland, and PoE housing.',
    chapterRef: 'Chapter 01 · Hardware',
  },
  {
    id: 'radar-4d',
    src: weather4dRadarImg,
    dimension: '4D',
    title: 'Atmospheric Rain-Fade Voxel Cube',
    caption:
      'Horizontal precipitation altitude slices intersected by an inclined satellite RF beam, visualizing Ku/Ka-band attenuation across storm cells.',
    chapterRef: 'Chapter 02 · Weather Radar',
  },
  {
    id: 'heatmap-3d',
    src: campground3dHeatmapImg,
    dimension: '3D',
    title: 'Campground Wi-Fi Mesh Coverage',
    caption:
      'Multi-zone concentric coverage domes around the central lodge satellite mast, cabins, and motorhome bays showing signal fall-off.',
    chapterRef: 'Chapter 04 · Hotspot Ops',
  },
  {
    id: 'ai-3d',
    src: aiOrchestrator3dImg,
    dimension: '3D',
    title: '5-Bot AI Orchestrator Topology',
    caption:
      'Central routing hub linked to five dedicated tools: Concierge Billing, Orbital Weather, Dish QoS, Broadcast Alerts, and SMS/Email Dispatch.',
    chapterRef: 'Chapter 06 · AI Agents',
  },
];

interface ManualChapter {
  id: string;
  index: string;
  title: string;
  summary: string;
  steps: string[];
  envKeys?: string[];
  plateId?: string;
}

const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: 'ch-arch',
    index: '01',
    title: 'System Architecture & Hardware',
    summary:
      'SkyLink Command pairs a React 19 + Tailwind CSS v4 frontend with an Express relay server on port 3000. All private credentials stay strictly server-side, while operator records (devices, vouchers, transactions, QoS policies, NVG preferences) persist in browser localStorage.',
    steps: [
      'Confirm the server health readout responds at GET /api/health before live shifts.',
      'Mount the phased-array dish with an unobstructed southern and northern sky arc over Pukekohe (-37.2033, 174.9036).',
      'Keep the waterproof cable gland and PoE enclosure sealed against coastal humidity and gusts.',
      'Use browser localStorage backups or CSV exports inside Live Admin and AI Agents for weekly archiving.',
    ],
    plateId: 'dish-3d',
  },
  {
    id: 'ch-orbital',
    index: '02',
    title: '2D / 3D / 4D Satellite Tracking & NVG Filters',
    summary:
      'Switch smoothly between the 2D NZ orbital map (with RainViewer radar playback and campground heatmap), the 3D WebGL Earth Globe, and the live 4D Spacetime Dish Studio spanning T-30m to T+60m.',
    steps: [
      'Open Satellites and pick 2D Map, 3D Globe, or 4D Studio from the primary view switcher.',
      'Enable Night Vision palette in the 2D map, then click Filter to tune phosphor color (P43 Green, P12 Amber, Gen-3 White), brightness (70–160%), scanline intensity (0–100%), and vignette.',
      'Inspect the tabular AOS/LOS schedule and Polar Sky Plot for upcoming Starlink and NOAA-15/18/19 passes.',
      'In the 4D Studio, press H anytime to collapse or expand the bottom control dock for unobstructed inspection.',
    ],
    plateId: 'orbital-4d',
  },
  {
    id: 'ch-oppo',
    index: '03',
    title: 'Oppo A6X Android SMS Alerts',
    summary:
      'Automated proximity alerts trigger toast notices, log entries, optional Telegram pushes, and instant SMS texts through your Oppo A6X Android HTTPS SMS Gateway webhook whenever a satellite passes within the configured range (km) or elevation (deg).',
    steps: [
      'Install MacroDroid, Tasker, or an Android HTTPS SMS Gateway app on the Oppo A6X device.',
      'Configure an HTTP POST trigger accepting JSON keys: to, message, priority, kind, and device.',
      'Set SMS_WEBHOOK_URL, optional SMS_WEBHOOK_TOKEN, and comma-separated NZ numbers in ADMIN_ALERT_PHONES.',
      'Open VoWiFi → Oppo A6X Android SMS, toggle auto-alerts on, and run Send Test Oppo A6X SMS.',
    ],
    envKeys: ['SMS_WEBHOOK_URL', 'SMS_WEBHOOK_TOKEN', 'ADMIN_ALERT_PHONES', 'OPPO_DEVICE_LABEL'],
  },
  {
    id: 'ch-vouchers',
    index: '04',
    title: 'Vouchers, PDF Tickets & Google Email (Resend)',
    summary:
      'Twilio has been fully removed. Guest vouchers support live countdown timers, batch printing, downloadable A6 PDF tickets powered by pdf-lib, NZ-normalized SMS dispatch, and formatted PDF email attachments via the Resend API.',
    steps: [
      'Open Vouchers → QR / SMS / Email on any voucher to switch between QR & PDF, SMS, and Google Email tabs.',
      'Click Download Formatted PDF Ticket for an instant printable skylink-voucher-<code>.pdf.',
      'Click Send Formatted PDF via Resend to email the attached PDF ticket automatically (or use Open in Gmail / Mail App with zero keys).',
      'On the Guest Captive Portal, entering a Receipt Email automatically creates a voucher and dispatches its PDF receipt upon checkout.',
    ],
    envKeys: ['RESEND_API_KEY', 'EMAIL_FROM'],
    plateId: 'heatmap-3d',
  },
  {
    id: 'ch-paypal',
    index: '05',
    title: 'PayPal Subscriptions & Billing',
    summary:
      'SkyLink Command connects directly to the PayPal Billing API for Sandbox or Live recurring weekly and monthly hotspot plans, complete with server-side verification and webhook handling.',
    steps: [
      'Start with PAYPAL_ENV=sandbox and configure your PayPal REST credentials and Plan IDs in server secrets.',
      'Point your PayPal webhook listener to POST /api/paypal/webhook.',
      'Use the PayPal tab to inspect live configuration readiness, create billing agreements, and verify active subscribers.',
    ],
    envKeys: [
      'PAYPAL_ENV',
      'PAYPAL_CLIENT_ID',
      'PAYPAL_CLIENT_SECRET',
      'PAYPAL_WEBHOOK_ID',
      'PAYPAL_PLAN_WEEKLY_STARTER',
      'PAYPAL_PLAN_WEEKLY',
      'PAYPAL_PLAN_MONTHLY_SOLO',
      'PAYPAL_PLAN_MONTHLY_CAMPER',
      'PAYPAL_PLAN_MONTHLY_FAMILY',
    ],
  },
  {
    id: 'ch-ai',
    index: '06',
    title: '5-Bot Central AI Orchestrator',
    summary:
      'Route guest support and admin diagnostics across five specialized tools with multi-model failover between OpenAI (gpt-4o → 4.1-mini → 4o-mini) and Groq (llama-3.3-70b-versatile → 8b-instant), plus an automatic local heuristic fallback.',
    steps: [
      'Use manage_hotspot_access for balance checks, payment verification, and MAC unlock/revoke.',
      'Use get_satellite_pass_and_weather for TLE pass predictions and NOAA SWPC Kp-index alerts.',
      'Use check_starlink_telemetry before advising guests about ping spikes or throttling.',
      'Use broadcast_noaa_alert for Telegram/Discord pushes and send_voucher_dispatch for SMS/email ticket delivery.',
    ],
    envKeys: ['OPENAI_API_KEY', 'GROQ_API_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'DISCORD_WEBHOOK_URL'],
    plateId: 'ai-3d',
  },
  {
    id: 'ch-docs',
    index: '07',
    title: 'Notion & Basecamp Workspace Sync',
    summary:
      'Every manual chapter, setup checklist, API route, and architecture note is packaged in README.md, MANUAL.md, docs/NOTION_IMPORT.md, and docs/BASECAMP_IMPORT.md so you can push via API or import manually in seconds.',
    steps: [
      'Use Download buttons below to grab Markdown or HTML packages immediately with zero API keys.',
      'In Notion: open Settings → Import → Markdown and select SKYLINK_NOTION_IMPORT.md.',
      'In Basecamp: paste SKYLINK_BASECAMP_IMPORT.html into a Doc or Message Board post.',
      'For one-click automated publishing, add Notion/Basecamp tokens in server secrets and click Push to Notion or Push to Basecamp.',
    ],
    envKeys: [
      'NOTION_API_KEY',
      'NOTION_PARENT_PAGE_ID',
      'BASECAMP_ACCESS_TOKEN',
      'BASECAMP_ACCOUNT_ID',
      'BASECAMP_PROJECT_ID',
    ],
  },
];

function PlateCard({
  plate,
  onOpen,
}: {
  plate: ManualPlate;
  onOpen: (plate: ManualPlate) => void;
}) {
  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onOpen(plate)}
      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-sky-500/60 dark:border-slate-800 dark:bg-[#0A0F1A] dark:hover:border-sky-500/50"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
        {!imgError ? (
          <img
            src={plate.src}
            alt={plate.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-sky-950 px-4 text-center text-slate-300">
            <BookOpen className="h-6 w-6 text-sky-400" />
            <p className="mt-2 text-xs font-medium">{plate.title}</p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-3 py-2">
          <span className="font-mono text-[11px] font-medium text-slate-100">
            {plate.dimension} Visual · {plate.chapterRef}
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{plate.title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {plate.caption}
        </p>
      </div>
    </button>
  );
}

export function OperationsManualView({
  station,
  theme,
  rainFadeDb = 0.45,
  onCopy,
}: {
  station: NzStation;
  theme: ThemeMode;
  rainFadeDb?: number;
  onCopy: (text: string, label: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('ch-arch');
  const [lightboxPlate, setLightboxPlate] = useState<ManualPlate | null>(null);
  const [docsStatus, setDocsStatus] = useState<DocsSyncStatusPayload | null>(null);
  const [health, setHealth] = useState<{
    ai?: {
      openai?: { configured?: boolean; model?: string };
      groq?: { configured?: boolean; model?: string };
      hybridActive?: boolean;
    };
    telegram?: { configured?: boolean };
    discord?: { configured?: boolean };
    dispatch?: { smsRelayConfigured?: boolean; emailRelayConfigured?: boolean };
    paypal?: { configured?: boolean; mode?: string };
    caches?: { satellitesCached?: number };
  } | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [syncingTarget, setSyncingTarget] = useState<'notion' | 'basecamp' | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    target: 'notion' | 'basecamp';
    tone: 'ok' | 'info' | 'err';
    text: string;
    url?: string | null;
    downloadUrl?: string;
  } | null>(null);

  const loadDocsStatus = async () => {
    setLoadingStatus(true);
    try {
      const [docsRes, healthRes] = await Promise.all([
        fetch('/api/docs/status'),
        fetch('/api/health'),
      ]);
      if (docsRes.ok) {
        const data = (await docsRes.json()) as DocsSyncStatusPayload;
        setDocsStatus(data);
      }
      if (healthRes.ok) {
        setHealth(await healthRes.json());
      }
    } catch {
      // keep silent fallback
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadDocsStatus();
  }, []);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return MANUAL_CHAPTERS;
    return MANUAL_CHAPTERS.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.steps.some((s) => s.toLowerCase().includes(q)) ||
        (c.envKeys && c.envKeys.some((k) => k.toLowerCase().includes(q)))
    );
  }, [searchQuery]);

  const activeChapter = useMemo(
    () => filteredChapters.find((c) => c.id === selectedChapterId) || filteredChapters[0] || MANUAL_CHAPTERS[0],
    [filteredChapters, selectedChapterId]
  );

  const activeChapterPlate = useMemo(
    () => VISUAL_PLATES.find((p) => p.id === activeChapter?.plateId) || null,
    [activeChapter]
  );

  const handleSync = async (target: 'notion' | 'basecamp') => {
    setSyncingTarget(target);
    setSyncFeedback(null);
    try {
      const res = await fetch(`/api/docs/${target}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docId: target }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        synced?: boolean;
        status?: string;
        reason?: string;
        error?: string;
        pageUrl?: string | null;
        messageUrl?: string | null;
        downloadUrl?: string;
      };
      if (json.synced) {
        setSyncFeedback({
          target,
          tone: 'ok',
          text:
            target === 'notion'
              ? 'Published documentation package to Notion successfully.'
              : 'Posted documentation update to Basecamp Message Board successfully.',
          url: json.pageUrl || json.messageUrl || null,
        });
      } else if (json.status === 'not_configured') {
        setSyncFeedback({
          target,
          tone: 'info',
          text: json.reason || `Configure ${target} API credentials on the server or use the instant export download.`,
          downloadUrl: json.downloadUrl,
        });
      } else {
        setSyncFeedback({
          target,
          tone: 'err',
          text: json.error || `Failed to sync with ${target}.`,
        });
      }
    } catch {
      setSyncFeedback({
        target,
        tone: 'err',
        text: `Unable to reach ${target} sync endpoint.`,
      });
    } finally {
      setSyncingTarget(null);
    }
  };

  const handleCopyDoc = async (id: 'readme' | 'manual' | 'notion' | 'basecamp', label: string) => {
    try {
      const res = await fetch(`/api/docs/bundle?id=${id}`);
      if (!res.ok) return;
      const text = await res.text();
      onCopy(text, label);
    } catch {
      // ignore fetch error
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0A0F1A]">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Standalone Documentation · 3D &amp; 4D Reference · {station.name}
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            SkyLink Command Operations Manual
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Step-by-step operator handbook covering orbital tracking, military NVG radar filters, Oppo A6X Android SMS alerts, PDF email ticketing, PayPal billing, the 5-bot AI orchestrator, and Notion/Basecamp publishing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <a
            href="/api/docs/bundle?id=manual&download=1"
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download MANUAL.md
          </a>
          <a
            href="/api/docs/bundle?id=readme&download=1"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5" />
            README.md
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Live Interactive 4D Spacetime Dish Studio */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Interactive 4D Orbital &amp; Dish Studio
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Drag to orbit · Scroll to zoom · Press H to hide controls
          </span>
        </div>
        <Orbital4DViewer
          station={station}
          satelliteName="STARLINK-NZ"
          elevationDeg={52}
          rangeKm={612}
          rainFadeDb={rainFadeDb}
          theme={theme}
        />
      </section>

      {/* Notion & Basecamp Workspace Sync + Export Center */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 print:hidden dark:border-slate-800 dark:bg-[#0A0F1A]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Notion &amp; Basecamp Sync
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Publish directly via server-side API credentials or download ready-to-import Markdown &amp; HTML packages.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDocsStatus()}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            Check Status
          </button>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {/* Notion Card */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#06090F]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Notion Workspace</h3>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {docsStatus?.notionConfigured && docsStatus?.notionParentConfigured
                    ? 'API Connected'
                    : 'Manual Import Ready'}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Includes overview, feature inventory, setup checklists, 5-bot tool matrix, and runbook commands formatted for Notion pages.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSync('notion')}
                disabled={syncingTarget !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <Send className="h-3.5 w-3.5" />
                {syncingTarget === 'notion' ? 'Pushing…' : 'Push to Notion'}
              </button>
              <a
                href="/api/docs/bundle?id=notion&download=1"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download .md
              </a>
              <button
                type="button"
                onClick={() => void handleCopyDoc('notion', 'Notion Import Markdown')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
          </div>

          {/* Basecamp Card */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#06090F]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Basecamp Project</h3>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {docsStatus?.basecampConfigured ? 'API Connected' : 'HTML / Doc Ready'}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Posts directly to your project&apos;s Message Board via the Basecamp REST API, or downloads clean semantic HTML for Docs &amp; Files.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSync('basecamp')}
                disabled={syncingTarget !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <Send className="h-3.5 w-3.5" />
                {syncingTarget === 'basecamp' ? 'Posting…' : 'Push to Basecamp'}
              </button>
              <a
                href="/api/docs/bundle?id=basecamp&format=html&download=1"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                Download HTML
              </a>
              <button
                type="button"
                onClick={() => void handleCopyDoc('basecamp', 'Basecamp Brief Markdown')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
          </div>
        </div>

        {syncFeedback && (
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
              syncFeedback.tone === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : syncFeedback.tone === 'err'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200'
            }`}
          >
            <div className="flex items-start gap-2">
              {syncFeedback.tone === 'ok' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
              <span>{syncFeedback.text}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {syncFeedback.url && (
                <a
                  href={syncFeedback.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline"
                >
                  Open <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {syncFeedback.downloadUrl && (
                <a
                  href={syncFeedback.downloadUrl}
                  className="inline-flex items-center gap-1 font-semibold underline"
                >
                  Download Export
                </a>
              )}
            </div>
          </div>
        )}

        {health && (
          <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Live Service Readiness (/api/health)
            </h3>
            <dl className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">AI Engine</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.ai?.openai?.configured && health.ai?.groq?.configured
                    ? 'OpenAI + Groq'
                    : health.ai?.openai?.configured
                      ? 'OpenAI'
                      : health.ai?.groq?.configured
                        ? 'Groq'
                        : 'Local Fallback'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Telegram Bot</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.telegram?.configured ? 'Configured' : 'Env Required'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Discord Bot</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.discord?.configured ? 'Configured' : 'Env Required'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Oppo A6X SMS</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.dispatch?.smsRelayConfigured ? 'Webhook Live' : 'App Fallback'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Resend Email</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.dispatch?.emailRelayConfigured ? 'API Live' : 'Gmail + PDF'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">PayPal Billing</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                  {health.paypal?.configured
                    ? `Live (${health.paypal.mode || 'api'})`
                    : `${(health.paypal?.mode || 'sandbox').toUpperCase()} Ready`}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      {/* Interactive Chapter Reader */}
      <section className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0A0F1A] print:hidden">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chapters or env vars…"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
            />
          </label>

          <nav className="space-y-1">
            {filteredChapters.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-slate-500">No matching chapters.</p>
            ) : (
              filteredChapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedChapterId(ch.id)}
                  className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    activeChapter?.id === ch.id
                      ? 'bg-sky-500/15 font-semibold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="font-mono text-[11px] tabular-nums opacity-75">{ch.index}</span>
                  <span>{ch.title}</span>
                </button>
              ))
            )}
          </nav>
        </div>

        <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#0A0F1A]">
          <div>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
              Chapter {activeChapter.index}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900 sm:text-xl dark:text-white">
              {activeChapter.title}
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {activeChapter.summary}
            </p>
          </div>

          <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              Standard Operating Procedure
            </h3>
            <ol className="space-y-2.5">
              {activeChapter.steps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
                  <span className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {activeChapter.envKeys && activeChapter.envKeys.length > 0 && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Server Environment Keys (never store in client code)
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                {activeChapter.envKeys.map((k) => (
                  <span key={k} className="text-sky-700 dark:text-sky-300">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          )}

          {activeChapterPlate && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <PlateCard plate={activeChapterPlate} onOpen={setLightboxPlate} />
            </div>
          )}
        </article>
      </section>

      {/* Full 3D & 4D Visual Reference Gallery */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            3D &amp; 4D Visual Reference Plates
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any plate to inspect full screen
          </span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {VISUAL_PLATES.map((plate) => (
            <PlateCard key={plate.id} plate={plate} onOpen={setLightboxPlate} />
          ))}
        </div>
      </section>

      {/* Full-Screen Lightbox */}
      {lightboxPlate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxPlate(null)}
        >
          <div
            className="relative w-full max-w-5xl overflow-hidden rounded-xl border border-slate-700 bg-[#0A0F1A]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-white">{lightboxPlate.title}</p>
                <p className="text-xs text-slate-400">
                  {lightboxPlate.dimension} Visual · {lightboxPlate.chapterRef}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPlate(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close plate preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={lightboxPlate.src}
              alt={lightboxPlate.title}
              referrerPolicy="no-referrer"
              className="max-h-[72vh] w-full object-contain bg-black"
            />
            <p className="border-t border-slate-800 px-4 py-3 text-xs leading-relaxed text-slate-300">
              {lightboxPlate.caption}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
