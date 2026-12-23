import React, { useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Copy,
  Cpu,
  DollarSign,
  Mail,
  Orbit,
  Radio,
  RefreshCw,
  Satellite,
  Send,
  ShieldCheck,
  Trash2,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  AiAgentRole,
  AiMessage,
  AiModelProfile,
  AiProviderStatus,
  BotStatusPayload,
  BotToolEvent,
  SpaceWeatherPayload,
  SystemHealthPayload,
} from '../types';

interface AiHybridAgentViewProps {
  messages: AiMessage[];
  onSendMessage: (msg: AiMessage) => void;
  onClearMessages: () => void;
  onCopy: (text: string, label: string) => void;
  spaceWeather: SpaceWeatherPayload | null;
  onRefreshSpaceWeather?: () => void;
  onBotAction?: (action: Record<string, unknown>) => void;
  liveContext: {
    stationName: string;
    rainFadeDb: number | null;
    windGustKmh: number | null;
    latencyMs: number;
    activeClients: number;
    revenueNzd: number;
    activeSatCount: number;
    closestSatSummary: string;
    activeAlerts: string[];
    recentLogs: string[];
  };
}

const ROLE_OPTIONS: Array<{
  id: AiAgentRole;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'auto', label: 'Auto Orchestrator', desc: 'Routes across all 5 sub-bots automatically', icon: Cpu },
  { id: 'triage', label: 'Fast Triage', desc: 'Sub-second alert, pass & dispatch checks', icon: Zap },
  { id: 'ops', label: 'Ops & QoS', desc: 'Deep dish diagnostics & VoWiFi tuning', icon: ShieldCheck },
  { id: 'weather', label: 'Orbital & SWPC', desc: 'NOAA-15/18/19 passes, Kp-index & rain fade', icon: CloudRain },
  { id: 'revenue', label: 'Billing & Dispatch', desc: 'MAC unlocks, PayPal subs, SMS & Email', icon: DollarSign },
];

const MODEL_PROFILES: Array<{
  id: AiModelProfile;
  label: string;
  detail: string;
}> = [
  { id: 'hybrid', label: 'Balanced Hybrid', detail: 'Auto-picks Groq vs OpenAI + failover' },
  { id: 'groq-fast', label: 'Ultra-Fast Groq', detail: 'Llama 3.3 70B → 8B instant failover' },
  { id: 'openai-deep', label: 'Deep OpenAI', detail: 'GPT-4o → 4.1-mini → 4o-mini failover' },
  { id: 'local-tools', label: 'Local 5-Bot Router', detail: 'Zero-latency deterministic tool execution' },
];

const QUICK_PROMPTS: Array<{ role: AiAgentRole; label: string; prompt: string }> = [
  {
    role: 'weather',
    label: 'Pukekohe NOAA & Kp-index',
    prompt: 'Check NOAA-15, NOAA-18, NOAA-19 and Starlink passes plus live SWPC Kp-index for Pukekohe.',
  },
  {
    role: 'ops',
    label: 'Dish telemetry & QoS check',
    prompt: 'Users report ping spikes and drops — check Starlink dish telemetry, obstructions, and QoS state.',
  },
  {
    role: 'revenue',
    label: 'Verify voucher & unlock MAC',
    prompt: 'Verify voucher NZ-FREE-WIFI and unlock MAC A4:83:E7:2B:91:04 for 24h access.',
  },
  {
    role: 'revenue',
    label: 'Dispatch voucher via SMS',
    prompt: 'Send voucher NZ-FREE-WIFI by SMS to 021 555 0199 for 24 Hours.',
  },
  {
    role: 'triage',
    label: 'Broadcast weather warning',
    prompt: 'Broadcast weather warning to captive portal: Heavy rain cell approaching Pukekohe — brief Ku-band fade possible.',
  },
];

function toolStatusBadge(status: BotToolEvent['status']) {
  switch (status) {
    case 'ok':
      return {
        label: 'Executed',
        cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      };
    case 'requires_info':
      return {
        label: 'Needs Info',
        cls: 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300',
      };
    case 'daemon_offline':
      return {
        label: 'Daemon Offline',
        cls: 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300',
      };
    case 'not_configured':
      return {
        label: 'Fallback Ready',
        cls: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
      };
  }
}

function botIcon(tool: BotToolEvent['tool']) {
  switch (tool) {
    case 'manage_hotspot_access':
      return Wifi;
    case 'get_satellite_pass_and_weather':
      return Satellite;
    case 'check_starlink_telemetry':
      return Wrench;
    case 'broadcast_noaa_alert':
      return Radio;
    case 'send_voucher_dispatch':
      return Mail;
  }
}

export function AiHybridAgentView({
  messages,
  onSendMessage,
  onClearMessages,
  onCopy,
  spaceWeather,
  onRefreshSpaceWeather,
  onBotAction,
  liveContext,
}: AiHybridAgentViewProps) {
  const [status, setStatus] = useState<AiProviderStatus | null>(null);
  const [botStatus, setBotStatus] = useState<BotStatusPayload | null>(null);
  const [health, setHealth] = useState<SystemHealthPayload | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [role, setRole] = useState<AiAgentRole>('auto');
  const [modelProfile, setModelProfile] = useState<AiModelProfile>('hybrid');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});

  const loadStatus = async () => {
    setStatusLoading(true);
    try {
      const [aiRes, botRes, healthRes] = await Promise.all([
        fetch('/api/ai/status'),
        fetch('/api/bots/status'),
        fetch('/api/health'),
      ]);
      if (aiRes.ok) setStatus((await aiRes.json()) as AiProviderStatus);
      if (botRes.ok) setBotStatus((await botRes.json()) as BotStatusPayload);
      if (healthRes.ok) setHealth((await healthRes.json()) as SystemHealthPayload);
    } catch {
      // Non-fatal
    } finally {
      setStatusLoading(false);
    }
    onRefreshSpaceWeather?.();
  };

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleTrace = (key: string) => {
    setExpandedTraces((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const submitPrompt = async (promptText: string, overrideRole?: AiAgentRole) => {
    const clean = promptText.trim();
    if (!clean || sending) return;
    const chosenRole = overrideRole || role;
    setError(null);
    setSending(true);

    const history = messages.slice(-10).map((m) => ({
      role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
      content: m.text.slice(0, 900),
    }));

    onSendMessage({
      id: `ai-u-${Date.now()}`,
      sender: 'user',
      text: clean,
      role: chosenRole,
      modelProfile,
      createdAt: new Date().toLocaleTimeString('en-NZ', { hour12: false }),
    });
    setInput('');

    try {
      const res = await fetch('/api/ai/hybrid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          role: chosenRole,
          modelProfile,
          history,
          context: {
            ...liveContext,
            kpIndex: spaceWeather?.kpIndex ?? null,
            stormLevel: spaceWeather?.stormLevel ?? null,
            paypalConfigured: health?.paypal.configured ?? false,
            smsRelayConfigured: health?.dispatch.smsRelayConfigured ?? false,
            emailRelayConfigured: health?.dispatch.emailRelayConfigured ?? false,
          },
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        reply: string;
        provider: 'openai' | 'groq' | 'local';
        model: string;
        modelProfile?: AiModelProfile;
        role: AiAgentRole;
        latencyMs: number;
        mode: 'live' | 'local-heuristic';
        toolEvents?: BotToolEvent[];
        clientAction?: Record<string, unknown>;
      };

      onSendMessage({
        id: `ai-a-${Date.now()}`,
        sender: 'agent',
        text: data.reply,
        role: data.role,
        provider: data.provider,
        model: data.model,
        modelProfile: data.modelProfile || modelProfile,
        latencyMs: data.latencyMs,
        mode: data.mode,
        toolEvents: Array.isArray(data.toolEvents) ? data.toolEvents : undefined,
        createdAt: new Date().toLocaleTimeString('en-NZ', { hour12: false }),
      });

      if (data.clientAction && onBotAction) {
        onBotAction(data.clientAction);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI orchestrator');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800/80">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Central AI Orchestrator &amp; 5 Sub-Bots
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Multi-turn memory + automatic failover across{' '}
            <span className="font-mono">OpenAI</span> (<span className="font-mono">gpt-4o → 4.1-mini → 4o-mini</span>) and{' '}
            <span className="font-mono">Groq</span> (<span className="font-mono">llama-3.3-70b → 8b</span>).
          </p>
        </div>

        <button
          type="button"
          onClick={loadStatus}
          disabled={statusLoading}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-500/50 dark:border-slate-800 dark:bg-[#0D131F] dark:text-slate-300"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* System Health Strip */}
      {health && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: 'CelesTrak TLE',
              value: `${health.caches.celestrakLiveCount}/${health.caches.satellitesCached} live`,
              ok: health.caches.celestrakLiveCount > 0,
            },
            {
              label: 'SWPC Space Wx',
              value: spaceWeather ? `Kp ${spaceWeather.kpIndex.toFixed(1)}` : health.caches.swpcCached ? 'Cached' : 'Standby',
              ok: Boolean(spaceWeather || health.caches.swpcCached),
            },
            {
              label: 'RainViewer Radar',
              value: `${health.caches.radarFramesCached} frames`,
              ok: health.caches.radarFramesCached > 0,
            },
            {
              label: 'PayPal Billing',
              value: health.paypal.configured ? health.paypal.mode.toUpperCase() : 'Env Needed',
              ok: health.paypal.configured,
            },
            {
              label: 'SMS / Email',
              value:
                health.dispatch.smsRelayConfigured || health.dispatch.emailRelayConfigured
                  ? 'Relay + Native'
                  : 'Native Ready',
              ok: true,
            },
            {
              label: 'Telegram Bot',
              value: health.telegram.configured ? 'Configured' : 'Unset',
              ok: health.telegram.configured,
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800/90 dark:bg-[#0D131F]"
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {item.label}
              </div>
              <div
                className={`mt-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                  item.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {item.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5 Specialized Sub-Bots Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {(botStatus?.bots || [
          {
            tool: 'manage_hotspot_access' as const,
            name: 'Concierge & Billing',
            role: 'MAC balance, voucher/PayPal checks & unlocks',
            status: 'ready' as const,
            note: 'Enforces MAC + payment ref guard',
          },
          {
            tool: 'get_satellite_pass_and_weather' as const,
            name: 'Orbital & Space Wx',
            role: 'Starlink, NOAA-15/18/19 & SWPC Kp-index',
            status: 'ready' as const,
            note: 'Default: Pukekohe (-37.2033, 174.9036)',
          },
          {
            tool: 'check_starlink_telemetry' as const,
            name: 'Dish Telemetry & QoS',
            role: 'Latency, obstructions, SNR & QoS state',
            status: 'simulated' as const,
            note: 'Local gRPC dish unreachable in cloud',
          },
          {
            tool: 'broadcast_noaa_alert' as const,
            name: 'NOAA & Broadcast',
            role: 'Captive portal, Telegram & Discord alerts',
            status: 'partial' as const,
            note: 'Portal live; TG/DC via env',
          },
          {
            tool: 'send_voucher_dispatch' as const,
            name: 'SMS & Email Dispatch',
            role: 'NZ phone norm, webhook, Resend & native links',
            status: 'partial' as const,
            note: 'Native sms:/mailto: ready (no Twilio)',
          },
        ]).map((bot) => {
          const Icon = botIcon(bot.tool);
          const isSwpc = bot.tool === 'get_satellite_pass_and_weather';
          const isBroadcast = bot.tool === 'broadcast_noaa_alert';
          const isDispatch = bot.tool === 'send_voucher_dispatch';
          return (
            <div
              key={bot.tool}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800/90 dark:bg-[#0D131F]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                    <span className="leading-snug">{bot.name}</span>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[10px] ${
                      bot.status === 'ready'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : bot.status === 'partial'
                          ? 'text-sky-600 dark:text-sky-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {bot.status === 'ready' ? 'Ready' : bot.status === 'partial' ? 'Active' : 'Fallback'}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {bot.role}
                </p>
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500 tabular-nums dark:border-slate-800/70 dark:text-slate-400">
                {isSwpc && spaceWeather ? (
                  <span className={spaceWeather.alertActive ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}>
                    Kp {spaceWeather.kpIndex.toFixed(1)} · {spaceWeather.stormLevel}
                  </span>
                ) : isBroadcast && botStatus ? (
                  <span>
                    Portal: On · TG: {botStatus.channels.telegram ? 'On' : 'Unset'} · DC:{' '}
                    {botStatus.channels.discord ? 'On' : 'Unset'}
                  </span>
                ) : isDispatch && botStatus ? (
                  <span>
                    SMS: {botStatus.channels.smsRelay ? 'Relay' : 'Native'} · Mail:{' '}
                    {botStatus.channels.emailRelay ? 'Resend' : 'Native'}
                  </span>
                ) : (
                  <span className="block truncate">{bot.note}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Model Profile Bar & Provider Status */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F] lg:col-span-2">
          <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-white">
            Model Profile &amp; Failover Strategy
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {MODEL_PROFILES.map((mp) => {
              const active = modelProfile === mp.id;
              return (
                <button
                  key={mp.id}
                  type="button"
                  onClick={() => setModelProfile(mp.id)}
                  className={`rounded-lg border p-2 text-left transition-colors ${
                    active
                      ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-500/10'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-[#080C15] dark:hover:border-slate-700'
                  }`}
                >
                  <div className={`text-[11px] font-semibold ${active ? 'text-sky-700 dark:text-sky-300' : 'text-slate-800 dark:text-slate-200'}`}>
                    {mp.label}
                  </div>
                  <div className="mt-0.5 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                    {mp.detail}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 dark:text-white">Groq &amp; OpenAI</span>
            <Orbit className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
          </div>
          <div className="mt-2 space-y-1 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">GROQ_API_KEY</span>
              <span className={status?.groq.configured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'}>
                {status?.groq.configured ? 'Ready' : 'Missing'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">OPENAI_API_KEY</span>
              <span className={status?.openai.configured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-300'}>
                {status?.openai.configured ? 'Ready' : 'Missing'}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 dark:text-white">Ground Context</span>
            <span className="font-mono text-[10px] text-slate-400">10-turn mem</span>
          </div>
          <dl className="mt-2 space-y-1 font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
            <div className="flex justify-between">
              <span>Station · Clients</span>
              <span>{liveContext.stationName} · {liveContext.activeClients}</span>
            </div>
            <div className="flex justify-between">
              <span>Latency · Fade</span>
              <span>
                {liveContext.latencyMs}ms · {liveContext.rainFadeDb !== null ? `${liveContext.rainFadeDb.toFixed(2)}dB` : '—'}
              </span>
            </div>
          </dl>
        </div>
      </div>

      {/* Main Agent Console */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Role & Quick Prompt Sidebar */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
            <h3 className="mb-3 text-xs font-semibold text-slate-900 dark:text-white">Routing Lane</h3>
            <div className="space-y-1.5">
              {ROLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = role === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRole(opt.id)}
                    className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                      active
                        ? 'border-sky-500/70 bg-sky-50/70 dark:bg-sky-500/10'
                        : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-[#080C15] dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`} />
                      <span>{opt.label}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
            <h3 className="mb-2.5 text-xs font-semibold text-slate-900 dark:text-white">Test All 5 Bots</h3>
            <div className="space-y-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={sending}
                  onClick={() => submitPrompt(qp.prompt, qp.role)}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-sky-500/50 hover:text-sky-600 disabled:opacity-50 dark:border-slate-800 dark:bg-[#080C15] dark:text-slate-300 dark:hover:text-sky-300"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Conversation Thread */}
        <div className="flex min-h-[500px] flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800/90 dark:bg-[#0D131F] lg:col-span-3">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800/80">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Activity className="h-3.5 w-3.5 text-sky-500" />
              <span>
                Orchestrator ·{' '}
                {modelProfile === 'local-tools'
                  ? 'Local 5-Bot Router'
                  : status?.hybridActive
                    ? `Live Failover (${modelProfile})`
                    : 'Deterministic 5-Bot Router v2'}
              </span>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onClearMessages}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 p-6 text-center dark:border-slate-800">
                <Cpu className="mb-3 h-8 w-8 text-sky-500/70" />
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  5-Bot Satellite Hotspot Orchestrator Ready
                </div>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Run any sub-bot test on the left or ask multi-part questions across MAC billing, Pukekohe NOAA/SWPC passes, dish telemetry, portal alerts, and SMS/Email voucher dispatch.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  {m.sender === 'agent' && m.toolEvents && m.toolEvents.length > 0 && (
                    <div className="mb-1.5 w-full max-w-[92%] space-y-1.5">
                      {m.toolEvents.map((ev, idx) => {
                        const EvIcon = botIcon(ev.tool);
                        const badge = toolStatusBadge(ev.status);
                        const traceKey = `${m.id}-ev-${idx}`;
                        const isOpen = Boolean(expandedTraces[traceKey]);
                        return (
                          <div
                            key={traceKey}
                            className="rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-[#06090F]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                                <EvIcon className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                <span>{ev.botLabel}</span>
                                <span className="font-mono text-[10px] font-normal text-slate-400">
                                  {ev.tool}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${badge.cls}`}>
                                  {badge.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleTrace(traceKey)}
                                  className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[10px] text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                                >
                                  JSON {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 text-slate-600 dark:text-slate-300">{ev.summary}</div>
                            {isOpen && (
                              <pre className="mt-2 overflow-x-auto rounded border border-slate-200 bg-white p-2 font-mono text-[10px] text-slate-700 dark:border-slate-800 dark:bg-[#0D131F] dark:text-slate-300">
                                {JSON.stringify(ev.args, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div
                    className={`max-w-[92%] rounded-xl border px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.sender === 'user'
                        ? 'border-sky-500/40 bg-sky-500/10 text-slate-900 dark:text-sky-100'
                        : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-[#080C15] dark:text-slate-200'
                    }`}
                  >
                    {m.text}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
                    <span>{m.createdAt}</span>
                    {m.sender === 'agent' && m.model && (
                      <>
                        <span>·</span>
                        <span className="uppercase">{m.provider}</span>
                        <span>{m.model}</span>
                        {m.modelProfile && <span>· {m.modelProfile}</span>}
                        {typeof m.latencyMs === 'number' && <span>· {m.latencyMs}ms</span>}
                        <button
                          type="button"
                          onClick={() => onCopy(m.text, 'agent reply')}
                          className="ml-1 inline-flex items-center gap-0.5 text-sky-500 hover:underline"
                        >
                          <Copy className="h-2.5 w-2.5" /> Copy
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className="font-mono text-xs text-sky-500">
                Routing request through 5-bot orchestrator ({modelProfile})…
              </div>
            )}
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPrompt(input);
            }}
            className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800/80"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1400}
              placeholder="Ask across all 5 bots — remembers your last 10 turns…"
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
