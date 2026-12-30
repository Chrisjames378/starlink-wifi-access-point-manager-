import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  CloudRain,
  Copy,
  Cpu,
  CreditCard,
  DollarSign,
  Download,
  Gauge,
  Moon,
  Orbit,
  Pause,
  PhoneCall,
  Play,
  Plus,
  Printer,
  QrCode,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Signal,
  Smartphone,
  Sun,
  Ticket,
  Trash2,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_ALERT_THRESHOLDS,
  INITIAL_LOGS,
  INITIAL_NODES,
  NZ_GROUND_STATIONS,
  createInitialDevices,
  createInitialTransactions,
  createInitialVouchers,
  decodeWmoWeatherCode,
  durationLabelToMs,
  generateInitialTelemetry,
} from './data/initialData';
import type {
  AiMessage,
  AlertThresholds,
  AppTab,
  BroadcastNotice,
  ConnectedDevice,
  LogEntry,
  MapPalette,
  NetworkNode,
  NvgConfig,
  NzGridPayload,
  NzWeatherPayload,
  OppoSmsStatusPayload,
  OrbitalTrackPoint,
  QosSettings,
  RadarManifest,
  SatelliteLiveState,
  SatelliteTle,
  PayPalSubscriptionItem,
  SpaceWeatherPayload,
  TelemetryPoint,
  ThemeMode,
  ToastState,
  TransactionItem,
  VoucherItem,
} from './types';
import {
  computeGroundTrack,
  formatCoord,
  formatRemaining,
  propagateSatellite,
} from './utils/orbital';
import { AiHybridAgentView } from './components/AiHybridAgentView';
import { BatchVoucherPrintModal } from './components/BatchVoucherPrintModal';
import { NzOrbitalMap, SAT_COLORS } from './components/NzOrbitalMap';
import { OperationsManualView } from './components/OperationsManualView';
import { NetworkWorkspaceView } from './components/NetworkWorkspaceView';
import { PasswordResetView } from './components/PasswordResetView';
import { PayPalSubscriptionsPanel } from './components/PayPalSubscriptionsPanel';
import { QrVoucherModal } from './components/QrVoucherModal';
import { SatelliteSearchModal } from './components/SatelliteSearchModal';
import { SatelliteTelemetryView } from './components/SatelliteTelemetryView';
import { StatCard, ToastBanner, ToggleRow } from './components/UiParts';

const STORAGE_KEY = 'skylink-command-state-v2';

interface PersistedState {
  theme: ThemeMode;
  mapPalette: MapPalette;
  nvgConfig: NvgConfig;
  stationId: string;
  devices: ConnectedDevice[];
  vouchers: VoucherItem[];
  transactions: TransactionItem[];
  nodes: NetworkNode[];
  logs: LogEntry[];
  qosSettings: QosSettings;
  alertThresholds: AlertThresholds;
  customSatellites: SatelliteTle[];
  aiMessages: AiMessage[];
  subscriptions: PayPalSubscriptionItem[];
}

function loadPersisted(): Partial<PersistedState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const initial = useMemo(() => loadPersisted(), []);

  const [theme, setTheme] = useState<ThemeMode>(initial.theme === 'light' ? 'light' : 'dark');
  const [mapPalette, setMapPalette] = useState<MapPalette>(
    initial.mapPalette === 'nightvision' ? 'nightvision' : 'standard'
  );
  const [nvgConfig, setNvgConfig] = useState<NvgConfig>(() => ({
    phosphor:
      initial.nvgConfig?.phosphor === 'amber' || initial.nvgConfig?.phosphor === 'white'
        ? initial.nvgConfig.phosphor
        : 'green',
    brightness:
      typeof initial.nvgConfig?.brightness === 'number'
        ? Math.max(70, Math.min(160, initial.nvgConfig.brightness))
        : 112,
    scanlineIntensity:
      typeof initial.nvgConfig?.scanlineIntensity === 'number'
        ? Math.max(0, Math.min(100, initial.nvgConfig.scanlineIntensity))
        : 42,
    vignette: initial.nvgConfig?.vignette !== false,
  }));
  const [oppoStatus, setOppoStatus] = useState<OppoSmsStatusPayload | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [telemetry, setTelemetry] = useState<TelemetryPoint[]>(generateInitialTelemetry);
  const [devices, setDevices] = useState<ConnectedDevice[]>(() =>
    Array.isArray(initial.devices) ? initial.devices : createInitialDevices()
  );
  const [vouchers, setVouchers] = useState<VoucherItem[]>(() =>
    Array.isArray(initial.vouchers) ? initial.vouchers : createInitialVouchers()
  );
  const [transactions, setTransactions] = useState<TransactionItem[]>(() =>
    Array.isArray(initial.transactions) ? initial.transactions : createInitialTransactions()
  );
  const [nodes, setNodes] = useState<NetworkNode[]>(() =>
    Array.isArray(initial.nodes) ? initial.nodes : INITIAL_NODES
  );
  const [logs, setLogs] = useState<LogEntry[]>(() =>
    Array.isArray(initial.logs) ? initial.logs : INITIAL_LOGS
  );
  const [alertThresholds, setAlertThresholds] = useState<AlertThresholds>(() => ({
    ...DEFAULT_ALERT_THRESHOLDS,
    ...(initial.alertThresholds || {}),
  }));
  const [customSatellites, setCustomSatellites] = useState<SatelliteTle[]>(() =>
    Array.isArray(initial.customSatellites) ? initial.customSatellites : []
  );
  const [aiMessages, setAiMessages] = useState<AiMessage[]>(() =>
    Array.isArray(initial.aiMessages) ? initial.aiMessages.slice(-24) : []
  );
  const [subscriptions, setSubscriptions] = useState<PayPalSubscriptionItem[]>(() =>
    Array.isArray(initial.subscriptions) ? initial.subscriptions : []
  );
  const [portalMode, setPortalMode] = useState<'one-time' | 'subscription'>('one-time');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const satAlertCooldownRef = useRef<Record<string, number>>({});
  const satWasInZoneRef = useRef<Record<string, boolean>>({});

  // Device Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'vowifi' | 'throttled'>('all');

  // Voucher Generator, Filters & Batch Print
  const [newVoucherDuration, setNewVoucherDuration] = useState('24 Hours');
  const [bulkCount, setBulkCount] = useState<number>(1);
  const [voucherFilter, setVoucherFilter] = useState<'all' | 'active' | 'used' | 'expired'>('all');
  const [voucherSearch, setVoucherSearch] = useState('');
  const [selectedVoucherIds, setSelectedVoucherIds] = useState<Set<string>>(new Set());
  const [qrModalVoucher, setQrModalVoucher] = useState<VoucherItem | null>(null);
  const [batchPrintOpen, setBatchPrintOpen] = useState(false);

  // Payments Filters
  const [txSearch, setTxSearch] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | 'COMPLETED' | 'REFUNDED'>('all');

  // QoS & Wi-Fi Calling
  const [qosSettings, setQosSettings] = useState<QosSettings>(
    initial.qosSettings || {
      sqmEnabled: true,
      vowifiPriority: true,
      udp500_4500: true,
      disableSipAlg: true,
      fastRoaming80211r: true,
      bandwidthCapMbps: 25,
    }
  );

  // Captive Portal Simulator
  const [selectedPlan, setSelectedPlan] = useState<'hour' | 'day' | 'week'>('day');
  const [voucherCode, setVoucherCode] = useState('');
  const [portalEmail, setPortalEmail] = useState('');
  const [portalReceiptStatus, setPortalReceiptStatus] = useState<string | null>(null);
  const [portalStatus, setPortalStatus] = useState<'idle' | 'processing' | 'connected'>('idle');
  const [deviceNameInput, setDeviceNameInput] = useState('Guest Phone');
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Live Satellite Telemetry, Radar & NZ Weather State
  const [baseSatellites, setBaseSatellites] = useState<SatelliteTle[]>([]);
  const [selectedSatId, setSelectedSatId] = useState<string>('starlink-423');
  const [addSatModalOpen, setAddSatModalOpen] = useState(false);
  const [tleLoading, setTleLoading] = useState<boolean>(false);
  const [lastTleSync, setLastTleSync] = useState<string | null>(null);
  const [stationId, setStationId] = useState<string>(initial.stationId || 'pukekohe');
  const [weather, setWeather] = useState<NzWeatherPayload | null>(null);
  const [nzGrid, setNzGrid] = useState<NzGridPayload | null>(null);
  const [radarManifest, setRadarManifest] = useState<RadarManifest | null>(null);
  const [spaceWeather, setSpaceWeather] = useState<SpaceWeatherPayload | null>(null);
  const [broadcastNotice, setBroadcastNotice] = useState<BroadcastNotice | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());

  const isDark = theme === 'dark';
  const chartTooltipStyle = {
    backgroundColor: isDark ? '#0A0F1A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#CBD5E1',
    color: isDark ? '#F1F5F9' : '#0F172A',
    borderRadius: '8px',
    fontSize: '12px',
    fontFamily: 'JetBrains Mono, monospace',
  };
  const chartGridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const chartTickColor = isDark ? '#64748B' : '#475569';

  const satellites = useMemo(() => {
    const baseIds = new Set(baseSatellites.map((s) => s.noradId));
    return [...baseSatellites, ...customSatellites.filter((c) => !baseIds.has(c.noradId))];
  }, [baseSatellites, customSatellites]);

  const existingNoradIds = useMemo(
    () => new Set(satellites.map((s) => s.noradId)),
    [satellites]
  );

  // Apply Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Persist operational state to localStorage
  useEffect(() => {
    try {
      const payload: PersistedState = {
        theme,
        mapPalette,
        nvgConfig,
        stationId,
        devices,
        vouchers,
        transactions,
        nodes,
        logs,
        qosSettings,
        alertThresholds,
        customSatellites,
        aiMessages: aiMessages.slice(-24),
        subscriptions,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota/private mode errors
    }
  }, [theme, mapPalette, nvgConfig, stationId, devices, vouchers, transactions, nodes, logs, qosSettings, alertThresholds, customSatellites, aiMessages, subscriptions]);

  useEffect(() => {
    fetch('/api/oppo-sms/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setOppoStatus(data as OppoSmsStatusPayload);
      })
      .catch(() => {
        // Non-fatal
      });
  }, []);

  const station = useMemo(
    () => NZ_GROUND_STATIONS.find((s) => s.id === stationId) || NZ_GROUND_STATIONS[0],
    [stationId]
  );

  const showToast = useCallback((msg: string, type: ToastState['type'] = 'success', durationMs = 3600) => {
    setToast({ msg, type });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), durationMs);
  }, []);

  const addLog = useCallback((text: string, level: LogEntry['level'] = 'info') => {
    const time = new Date().toLocaleTimeString('en-NZ', { hour12: false });
    setLogs((prev) => [{ id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, time, level, text }, ...prev.slice(0, 24)]);
  }, []);

  const copyText = useCallback(
    (text: string, label = 'value') => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      showToast(`Copied ${label} to clipboard`, 'info');
    },
    [showToast]
  );

  const resetDemoData = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setDevices(createInitialDevices());
    setVouchers(createInitialVouchers());
    setTransactions(createInitialTransactions());
    setNodes(INITIAL_NODES);
    setLogs(INITIAL_LOGS);
    setCustomSatellites([]);
    setAiMessages([]);
    setSubscriptions([]);
    setMapPalette('standard');
    setAlertThresholds(DEFAULT_ALERT_THRESHOLDS);
    setSelectedVoucherIds(new Set());
    showToast('Reset local dashboard records to defaults', 'info');
  };

  // Live API fetches
  const fetchTles = useCallback(
    async (refresh = false) => {
      setTleLoading(true);
      try {
        const res = await fetch(`/api/satellites/tle${refresh ? '?refresh=1' : ''}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { satellites: SatelliteTle[]; updatedAt: string };
        if (Array.isArray(data.satellites) && data.satellites.length > 0) {
          setBaseSatellites(data.satellites);
          setLastTleSync(data.updatedAt || new Date().toISOString());
          if (refresh) {
            const liveCount = data.satellites.filter((s) => s.source === 'celestrak').length;
            showToast(`Synced ${liveCount}/${data.satellites.length} live CelesTrak feeds`);
            addLog(`Orbital ephemeris refreshed (${liveCount}/${data.satellites.length} live)`, 'ok');
          }
        }
      } catch {
        if (refresh) showToast('Could not reach satellite TLE service', 'error');
      } finally {
        setTleLoading(false);
      }
    },
    [addLog, showToast]
  );

  const fetchWeather = useCallback(
    async (targetStationId: string, refresh = false) => {
      setWeatherLoading(true);
      setWeatherError(null);
      try {
        const qs = new URLSearchParams({ station: targetStationId });
        if (refresh) qs.set('refresh', '1');
        const res = await fetch(`/api/weather/nz?${qs.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as NzWeatherPayload;
        setWeather(data);
        if (refresh) showToast(`Updated ${data.station.name} weather telemetry`);
      } catch {
        setWeatherError('Live Open-Meteo weather feed is temporarily unreachable');
      } finally {
        setWeatherLoading(false);
      }
    },
    [showToast]
  );

  const fetchNzGrid = useCallback(async (refresh = false) => {
    try {
      const res = await fetch(`/api/weather/nz-grid${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as NzGridPayload;
      if (data && Array.isArray(data.stations)) setNzGrid(data);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchRadar = useCallback(async () => {
    try {
      const res = await fetch('/api/radar/latest');
      if (!res.ok) return;
      const data = (await res.json()) as RadarManifest;
      if (Array.isArray(data.frames)) setRadarManifest(data);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchSpaceWeather = useCallback(async () => {
    try {
      const res = await fetch('/api/space-weather/kp');
      if (!res.ok) return;
      const data = (await res.json()) as SpaceWeatherPayload;
      if (typeof data.kpIndex === 'number') setSpaceWeather(data);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    fetchTles(false);
    fetchNzGrid(false);
    fetchRadar();
    fetchSpaceWeather();
  }, [fetchTles, fetchNzGrid, fetchRadar, fetchSpaceWeather]);

  useEffect(() => {
    fetchWeather(stationId, false);
  }, [stationId, fetchWeather]);

  // 1-second master clock for orbital propagation + voucher/device expiry timers
  useEffect(() => {
    const id = setInterval(() => {
      if (!isPaused) setNowDate(new Date());
    }, 1000);
    return () => clearInterval(id);
  }, [isPaused]);

  const nowMs = nowDate.getTime();

  // Compute live satellite positions every second
  const liveSatStates = useMemo<Record<string, SatelliteLiveState>>(() => {
    const map: Record<string, SatelliteLiveState> = {};
    for (const sat of satellites) {
      map[sat.id] = propagateSatellite(sat, station, nowDate);
    }
    return map;
  }, [satellites, station, nowDate]);

  const trackMinuteBucket = Math.floor(nowMs / 60000);
  const groundTracks = useMemo<Record<string, OrbitalTrackPoint[][]>>(() => {
    const map: Record<string, OrbitalTrackPoint[][]> = {};
    const refDate = new Date(trackMinuteBucket * 60000);
    for (const sat of satellites) {
      map[sat.id] = computeGroundTrack(sat, refDate, 40, 56, 40);
    }
    return map;
  }, [satellites, trackMinuteBucket]);

  // Simulated Wi-Fi throughput & latency loop
  useEffect(() => {
    if (isPaused) return;
    const interval = setInterval(() => {
      const now = new Date();
      const timeLabel = now.toLocaleTimeString('en-NZ', {
        hour12: false,
        minute: '2-digit',
        second: '2-digit',
      });
      setDevices((prev) =>
        prev.map((d) => {
          if (d.status !== 'active') return d;
          const cap = d.throttled ? 5 : 95;
          const deltaDown = (Math.random() - 0.48) * 10;
          const deltaUp = (Math.random() - 0.48) * 2.5;
          return {
            ...d,
            down: Number(Math.max(0.4, Math.min(cap, d.down + deltaDown)).toFixed(1)),
            up: Number(Math.max(0.1, Math.min(18, d.up + deltaUp)).toFixed(1)),
          };
        })
      );
      setTelemetry((prev) => {
        const weatherPenalty = weather ? Math.round(weather.linkImpact.fadeDb * 2) : 0;
        const baseLat = (qosSettings.sqmEnabled ? 27 : 68) + weatherPenalty;
        const jitter = qosSettings.sqmEnabled ? 12 : 45;
        return [
          ...prev.slice(1),
          {
            time: timeLabel,
            download: Math.floor(95 + Math.random() * 115),
            upload: Math.floor(15 + Math.random() * 20),
            latency: Math.floor(baseLat + Math.random() * jitter),
            rainFadeDb: weather ? Number(weather.linkImpact.fadeDb.toFixed(2)) : undefined,
            windGustKmh: weather ? Number(weather.current.windGustKmh.toFixed(1)) : undefined,
            station: station.name,
            kpIndex: spaceWeather?.kpIndex,
          },
        ];
      });
    }, 2000);
    return () => clearInterval(interval);
  }, [qosSettings.sqmEnabled, isPaused, weather, station.name, spaceWeather?.kpIndex]);

  // Derived metrics & analytics
  const latest = telemetry[telemetry.length - 1] || { download: 0, upload: 0, latency: 32 };
  const activeDevices = useMemo(() => devices.filter((d) => d.status === 'active'), [devices]);
  const totalDown = useMemo(
    () => activeDevices.reduce((sum, d) => sum + d.down, 0).toFixed(1),
    [activeDevices]
  );
  const totalUp = useMemo(
    () => activeDevices.reduce((sum, d) => sum + d.up, 0).toFixed(1),
    [activeDevices]
  );
  const activeCalls = useMemo(() => activeDevices.filter((d) => d.vowifi).length, [activeDevices]);

  const completedRevenue = useMemo(
    () => transactions.filter((t) => t.status === 'COMPLETED').reduce((s, t) => s + t.amount, 0),
    [transactions]
  );
  const refundedAmount = useMemo(
    () => transactions.filter((t) => t.status === 'REFUNDED').reduce((s, t) => s + t.amount, 0),
    [transactions]
  );
  const avgOrderValue = useMemo(() => {
    const completed = transactions.filter((t) => t.status === 'COMPLETED');
    return completed.length ? completedRevenue / completed.length : 0;
  }, [transactions, completedRevenue]);

  const planBreakdownData = useMemo(() => {
    const buckets: Record<string, { plan: string; revenue: number; orders: number }> = {};
    for (const tx of transactions) {
      if (tx.status !== 'COMPLETED') continue;
      if (!buckets[tx.plan]) buckets[tx.plan] = { plan: tx.plan, revenue: 0, orders: 0 };
      buckets[tx.plan].revenue += tx.amount;
      buckets[tx.plan].orders += 1;
    }
    return Object.values(buckets).sort((a, b) => b.revenue - a.revenue);
  }, [transactions]);

  const revenueTrendData = useMemo(() => {
    const days: Record<string, { day: string; order: number; revenue: number }> = {};
    for (const tx of transactions) {
      if (tx.status !== 'COMPLETED') continue;
      const d = new Date(tx.createdAt || Date.now());
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric' });
      if (!days[key]) days[key] = { day: label, order: d.getTime(), revenue: 0 };
      days[key].revenue += tx.amount;
    }
    return Object.values(days).sort((a, b) => a.order - b.order);
  }, [transactions]);

  // Compute satellites currently inside the automated proximity trigger zone
  const alertSatIds = useMemo(() => {
    const set = new Set<string>();
    if (!alertThresholds.satAlertsEnabled) return set;
    for (const sat of satellites) {
      const st = liveSatStates[sat.id];
      if (!st?.valid) continue;
      if (st.groundDistanceKm <= alertThresholds.satRangeKm || st.elevationDeg >= alertThresholds.satElevationDeg) {
        set.add(sat.id);
      }
    }
    return set;
  }, [satellites, liveSatStates, alertThresholds.satAlertsEnabled, alertThresholds.satRangeKm, alertThresholds.satElevationDeg]);

  // Automated edge-triggered satellite proximity alert system (toast + event log)
  useEffect(() => {
    if (!alertThresholds.satAlertsEnabled || satellites.length === 0) return;
    const now = Date.now();
    const COOLDOWN_MS = 5 * 60 * 1000;

    for (const sat of satellites) {
      const st = liveSatStates[sat.id];
      if (!st?.valid) continue;
      const inZone =
        st.groundDistanceKm <= alertThresholds.satRangeKm ||
        st.elevationDeg >= alertThresholds.satElevationDeg;
      const wasInZone = Boolean(satWasInZoneRef.current[sat.id]);
      const lastFired = satAlertCooldownRef.current[sat.id] || 0;

      if (inZone && !wasInZone && now - lastFired > COOLDOWN_MS) {
        const triggerReason =
          st.groundDistanceKm <= alertThresholds.satRangeKm
            ? `${Math.round(st.groundDistanceKm)} km ground range`
            : `${st.elevationDeg.toFixed(1)}° elevation`;
        const summary = `PASS ALERT: ${sat.name} inside ${station.name} zone (${triggerReason} · El ${st.elevationDeg.toFixed(1)}° · Range ${Math.round(st.groundDistanceKm)} km)`;
        addLog(summary, 'warn');
        showToast(summary, 'info', 5200);
        satAlertCooldownRef.current[sat.id] = now;

        if (alertThresholds.telegramAutoAlerts !== false) {
          fetch('/api/telegram/alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind: 'proximity', text: summary }),
          })
            .then((r) => r.json())
            .then((res: { delivered?: boolean; status?: string }) => {
              if (res.delivered) addLog(`Telegram proximity alert delivered for ${sat.name}`, 'ok');
            })
            .catch(() => {
              // Silent background broadcast failure
            });
        }

        if (alertThresholds.oppoSmsAutoAlert) {
          fetch('/api/oppo-sms/notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'satellite_alert',
              recipients: alertThresholds.adminAlertPhones || '',
              message: summary,
            }),
          })
            .then((r) => r.json())
            .then((res: { delivered?: boolean; device?: string; deliveredCount?: number }) => {
              if (res.delivered) {
                addLog(
                  `${res.device || 'Oppo A6X'} SMS proximity alert sent to ${res.deliveredCount || 1} admin phone(s)`,
                  'ok'
                );
              }
            })
            .catch(() => {
              // Silent background SMS failure
            });
        }
      }
      satWasInZoneRef.current[sat.id] = inZone;
    }
  }, [
    satellites,
    liveSatStates,
    station.name,
    alertThresholds.satAlertsEnabled,
    alertThresholds.satRangeKm,
    alertThresholds.satElevationDeg,
    alertThresholds.telegramAutoAlerts,
    alertThresholds.oppoSmsAutoAlert,
    alertThresholds.adminAlertPhones,
    addLog,
    showToast,
  ]);

  // Reset proximity edge flags when switching NZ ground stations so immediate passes alert cleanly
  useEffect(() => {
    satWasInZoneRef.current = {};
  }, [stationId]);

  const closestSatSummary = useMemo(() => {
    let bestName = '';
    let bestState: SatelliteLiveState | null = null;
    for (const sat of satellites) {
      const st = liveSatStates[sat.id];
      if (!st?.valid) continue;
      if (!bestState || st.groundDistanceKm < bestState.groundDistanceKm) {
        bestState = st;
        bestName = sat.name;
      }
    }
    if (!bestState) return 'Waiting for orbital ephemeris';
    return `${bestName} (${Math.round(bestState.groundDistanceKm)} km ground · ${bestState.elevationDeg.toFixed(1)}° el)`;
  }, [satellites, liveSatStates]);

  const handleTestProximityAlert = useCallback(() => {
    const sample = satellites.find((s) => s.id === selectedSatId) || satellites[0];
    const name = sample ? sample.name : 'NOAA-20';
    const msg = `PASS ALERT (Test): ${name} passed within ${alertThresholds.satRangeKm} km / ${alertThresholds.satElevationDeg}° el of ${station.name}`;
    addLog(msg, 'warn');
    showToast(msg, 'info', 5200);
  }, [satellites, selectedSatId, alertThresholds.satRangeKm, alertThresholds.satElevationDeg, station.name, addLog, showToast]);

  // Active threshold alerts
  const activeAlerts = useMemo(() => {
    const list: string[] = [];
    if (latest.latency > alertThresholds.latencyMs) {
      list.push(`Starlink latency ${latest.latency} ms exceeds ${alertThresholds.latencyMs} ms threshold`);
    }
    if (weather && weather.linkImpact.fadeDb >= alertThresholds.rainFadeDb) {
      list.push(`${station.name} rain-fade estimate ${weather.linkImpact.fadeDb.toFixed(2)} dB exceeds ${alertThresholds.rainFadeDb} dB`);
    }
    if (weather && weather.current.windGustKmh >= alertThresholds.windGustKmh) {
      list.push(`${station.name} wind gusts ${Math.round(weather.current.windGustKmh)} km/h exceed ${alertThresholds.windGustKmh} km/h`);
    }
    if (alertSatIds.size > 0) {
      const names = satellites
        .filter((s) => alertSatIds.has(s.id))
        .map((s) => s.shortLabel || s.name)
        .join(', ');
      list.push(`Satellite proximity trigger active (${names}) over ${station.name}`);
    }
    return list;
  }, [latest.latency, weather, station.name, alertThresholds, alertSatIds, satellites]);

  // Filtered Lists
  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      const q = searchQuery.toLowerCase();
      const matches =
        d.name.toLowerCase().includes(q) ||
        d.mac.toLowerCase().includes(q) ||
        d.plan.toLowerCase().includes(q);
      if (!matches) return false;
      if (deviceFilter === 'vowifi') return d.vowifi;
      if (deviceFilter === 'throttled') return d.throttled;
      return true;
    });
  }, [devices, searchQuery, deviceFilter]);

  const effectiveVouchers = useMemo(() => {
    return vouchers.map((v) => {
      if (v.status === 'active' && v.expiresAt && v.expiresAt <= nowMs) {
        return { ...v, status: 'expired' as const };
      }
      return v;
    });
  }, [vouchers, nowMs]);

  const filteredVouchers = useMemo(() => {
    return effectiveVouchers.filter((v) => {
      const q = voucherSearch.toLowerCase();
      if (q && !v.code.toLowerCase().includes(q) && !v.duration.toLowerCase().includes(q)) {
        return false;
      }
      if (voucherFilter !== 'all' && v.status !== voucherFilter) return false;
      return true;
    });
  }, [effectiveVouchers, voucherFilter, voucherSearch]);

  const selectedVouchersForPrint = useMemo(
    () => effectiveVouchers.filter((v) => selectedVoucherIds.has(v.id)),
    [effectiveVouchers, selectedVoucherIds]
  );

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const q = txSearch.toLowerCase();
      if (
        q &&
        !tx.id.toLowerCase().includes(q) &&
        !tx.device.toLowerCase().includes(q) &&
        !tx.plan.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (txFilter !== 'all' && tx.status !== txFilter) return false;
      return true;
    });
  }, [transactions, txSearch, txFilter]);

  const callQualityScore = useMemo(() => {
    let score = 55;
    if (qosSettings.sqmEnabled) score += 18;
    if (qosSettings.vowifiPriority) score += 12;
    if (qosSettings.udp500_4500) score += 8;
    if (qosSettings.disableSipAlg) score += 4;
    if (qosSettings.fastRoaming80211r) score += 2;
    return Math.min(99, score);
  }, [qosSettings]);

  const exportCsv = (rows: Record<string, unknown>[], filename: string) => {
    if (!rows.length) return;
    const sanitizeCell = (val: unknown) => {
      const str = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => sanitizeCell(r[h])).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filename}`, 'info');
  };

  // Actions
  const generateVoucher = () => {
    const count = Math.max(1, Math.min(20, Number(bulkCount) || 1));
    const prefix = newVoucherDuration.startsWith('2 ')
      ? 'CAFE'
      : newVoucherDuration.startsWith('4 ')
        ? 'HALF'
        : newVoucherDuration.startsWith('24')
          ? 'DAY'
          : 'WK';
    const durationMs = durationLabelToMs(newVoucherDuration);
    const now = Date.now();
    const createdList: VoucherItem[] = Array.from({ length: count }, (_, idx) => {
      const rand = Math.floor(1000 + Math.random() * 8999);
      return {
        id: `v-${now}-${idx}`,
        code: `NZ-${prefix}-${rand}`,
        duration: newVoucherDuration,
        durationMs,
        status: 'active',
        created: 'Just now',
        createdAt: now,
        expiresAt: now + durationMs,
      };
    });
    setVouchers((prev) => [...createdList, ...prev]);
    addLog(`Generated ${count} voucher(s) (${newVoucherDuration})`, 'ok');
    showToast(
      count === 1 ? `Generated voucher ${createdList[0].code}` : `Generated ${count} vouchers`
    );
  };

  const extendVoucher = (id: string, addHours: number) => {
    const addMs = addHours * 3600 * 1000;
    let targetCode = '';
    setVouchers((prev) =>
      prev.map((v) => {
        if (v.id !== id) return v;
        targetCode = v.code;
        const base = Math.max(Date.now(), v.expiresAt || Date.now());
        return {
          ...v,
          status: v.status === 'expired' ? 'active' : v.status,
          expiresAt: base + addMs,
          durationMs: Math.max(v.durationMs, base + addMs - v.createdAt),
        };
      })
    );
    if (targetCode) {
      addLog(`Extended voucher ${targetCode} by +${addHours}h`, 'ok');
      showToast(`Extended ${targetCode} (+${addHours}h)`);
    }
  };

  const clearExpiredVouchers = () => {
    const expiredIds = new Set(
      effectiveVouchers.filter((v) => v.status === 'expired').map((v) => v.id)
    );
    if (expiredIds.size === 0) {
      showToast('No expired vouchers to clear', 'info');
      return;
    }
    setVouchers((prev) => prev.filter((v) => !expiredIds.has(v.id)));
    setSelectedVoucherIds((prev) => {
      const next = new Set(prev);
      expiredIds.forEach((id) => next.delete(id));
      return next;
    });
    addLog(`Cleared ${expiredIds.size} expired voucher(s)`, 'info');
    showToast(`Cleared ${expiredIds.size} expired voucher(s)`, 'info');
  };

  const selectActiveVouchers = () => {
    const activeIds = filteredVouchers.filter((v) => v.status === 'active').map((v) => v.id);
    setSelectedVoucherIds(new Set(activeIds));
    showToast(`Selected ${activeIds.length} active voucher(s) for printing`, 'info');
  };

  const toggleVoucherSelect = (id: string) => {
    setSelectedVoucherIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVouchers = () => {
    if (selectedVoucherIds.size === filteredVouchers.length && filteredVouchers.length > 0) {
      setSelectedVoucherIds(new Set());
    } else {
      setSelectedVoucherIds(new Set(filteredVouchers.map((v) => v.id)));
    }
  };

  const refundTransaction = (txId: string) => {
    const target = transactions.find((t) => t.id === txId);
    if (!target || target.status === 'REFUNDED') return;
    setTransactions((prev) => prev.map((t) => (t.id === txId ? { ...t, status: 'REFUNDED' } : t)));
    addLog(`Refunded PayPal order ${txId} (−$${target.amount.toFixed(2)} NZD)`, 'info');
    showToast(`Refunded ${txId} ($${target.amount.toFixed(2)} NZD)`, 'info');
  };

  const rebootNode = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    if (!node) return;
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, status: 'rebooting' } : n)));
    addLog(`Rebooting ${node.name}...`, 'info');
    showToast(`Rebooting ${node.name}...`, 'info');
    setTimeout(() => {
      setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, status: 'online' } : n)));
      addLog(`${node.name} is back online`, 'ok');
      showToast(`${node.name} is back online`);
    }, 2500);
  };

  const toggleThrottle = (id: string) => {
    setDevices((prev) =>
      prev.map((d) => {
        if (d.id === id) {
          const next = !d.throttled;
          showToast(
            next ? `Throttled ${d.name} to 5 Mbps` : `Removed throttle for ${d.name}`,
            'info'
          );
          return { ...d, throttled: next };
        }
        return d;
      })
    );
  };

  const kickDevice = (id: string) => {
    const dev = devices.find((d) => d.id === id);
    setDevices((prev) => prev.filter((d) => d.id !== id));
    if (dev) {
      addLog(`Disconnected ${dev.name} (${dev.mac})`, 'warn');
      showToast(`Disconnected ${dev.name}`, 'error');
    }
  };

  const deleteVoucher = (id: string) => {
    setVouchers((prev) => prev.filter((v) => v.id !== id));
    setSelectedVoucherIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    showToast('Voucher removed', 'info');
  };

  const toggleQos = (key: keyof Omit<QosSettings, 'bandwidthCapMbps'>, label: string) => {
    setQosSettings((prev) => {
      const next = !prev[key];
      showToast(`${label} ${next ? 'enabled' : 'disabled'}`, next ? 'success' : 'info');
      addLog(`${label} ${next ? 'enabled' : 'disabled'}`, next ? 'ok' : 'info');
      return { ...prev, [key]: next };
    });
  };

  const handleAddCustomSatellite = (sat: SatelliteTle) => {
    setCustomSatellites((prev) => [...prev.filter((p) => p.noradId !== sat.noradId), sat]);
    setSelectedSatId(sat.id);
    addLog(`Added satellite ${sat.name} (NORAD ${sat.noradId})`, 'ok');
    showToast(`Added ${sat.name} to live tracker`);
  };

  const handleRemoveCustomSatellite = (id: string) => {
    const target = customSatellites.find((s) => s.id === id);
    setCustomSatellites((prev) => prev.filter((s) => s.id !== id));
    if (selectedSatId === id) setSelectedSatId('starlink-423');
    if (target) showToast(`Removed ${target.name}`, 'info');
  };

  const handleBotClientAction = useCallback(
    (action: Record<string, unknown>) => {
      const type = String(action.type || '');
      if (type === 'broadcast_noaa_alert') {
        const message = String(action.message || '').trim().slice(0, 500);
        const alertType =
          action.alert_type === 'push_network_notice' ? 'push_network_notice' : 'push_weather_warning';
        const channel =
          action.channel === 'all' || action.channel === 'telegram' ? action.channel : 'captive_portal';
        if (!message) return;
        const notice: BroadcastNotice = {
          id: `notice-${Date.now()}`,
          alertType,
          message,
          channel,
          createdAt: new Date().toLocaleTimeString('en-NZ', { hour12: false }),
        };
        setBroadcastNotice(notice);
        addLog(`Portal broadcast (${alertType === 'push_weather_warning' ? 'Weather' : 'Notice'}): ${message}`, 'warn');
        showToast('Published broadcast banner to Guest Captive Portal', 'info', 4600);
        return;
      }

      if (type === 'manage_hotspot_access') {
        const op = String(action.action || '');
        const mac = String(action.mac_address || '').trim().toUpperCase();
        const paymentRef = String(action.payment_reference || '').trim().toUpperCase();
        const durationMin = Math.max(15, Math.min(10080, Number(action.duration_minutes) || 1440));
        if (!mac) return;

        const existingDev = devices.find((d) => d.mac.toUpperCase() === mac);
        const matchedVoucher = paymentRef
          ? effectiveVouchers.find((v) => v.code.toUpperCase() === paymentRef)
          : undefined;
        const matchedTx = paymentRef
          ? transactions.find((t) => t.id.toUpperCase() === paymentRef && t.status === 'COMPLETED')
          : undefined;

        if (op === 'check_balance') {
          if (existingDev) {
            const rem = existingDev.expiresAt ? formatRemaining(existingDev.expiresAt - nowMs) : existingDev.timeLeft;
            showToast(`${existingDev.name} (${mac}): ${rem} remaining`, 'info', 4600);
            addLog(`Concierge checked balance for ${mac}: ${rem} remaining`, 'info');
          } else {
            showToast(`No active session found for ${mac}`, 'info', 4200);
          }
          return;
        }

        if (op === 'verify_payment') {
          if (matchedVoucher && matchedVoucher.status === 'active') {
            showToast(`Verified active voucher ${matchedVoucher.code} (${matchedVoucher.duration})`, 'success', 4600);
            addLog(`Concierge verified voucher ${matchedVoucher.code} for ${mac}`, 'ok');
          } else if (matchedTx) {
            showToast(`Verified PayPal order ${matchedTx.id} ($${matchedTx.amount.toFixed(2)} NZD)`, 'success', 4600);
            addLog(`Concierge verified PayPal order ${matchedTx.id} for ${mac}`, 'ok');
          } else {
            showToast(`No matching valid voucher or PayPal order for "${paymentRef || 'empty'}"`, 'error', 4600);
          }
          return;
        }

        if (op === 'revoke_mac') {
          if (existingDev) {
            setDevices((prev) => prev.filter((d) => d.mac.toUpperCase() !== mac));
            addLog(`Concierge revoked access for ${existingDev.name} (${mac})`, 'warn');
            showToast(`Revoked access for ${mac}`, 'error', 4200);
          } else {
            showToast(`MAC ${mac} is not currently connected`, 'info', 4000);
          }
          return;
        }

        if (op === 'unlock_mac') {
          const validVoucher = matchedVoucher && matchedVoucher.status === 'active' ? matchedVoucher : null;
          if (!validVoucher && !matchedTx) {
            addLog(`Blocked unlock for ${mac}: ref "${paymentRef}" not verified in ledger/vouchers`, 'warn');
            showToast(`Unlock blocked: "${paymentRef}" is not an active voucher or completed PayPal order`, 'error', 5200);
            return;
          }
          const now = Date.now();
          const grantMs = validVoucher ? validVoucher.durationMs || durationMin * 60 * 1000 : durationMin * 60 * 1000;
          const label = validVoucher ? `Voucher (${validVoucher.duration})` : `PayPal (${matchedTx!.id})`;
          if (validVoucher) {
            setVouchers((prev) =>
              prev.map((v) =>
                v.id === validVoucher.id ? { ...v, status: 'used', redeemedBy: mac } : v
              )
            );
          }
          if (existingDev) {
            setDevices((prev) =>
              prev.map((d) =>
                d.mac.toUpperCase() === mac
                  ? {
                      ...d,
                      status: 'active',
                      throttled: false,
                      plan: label,
                      expiresAt: Math.max(now, d.expiresAt || now) + grantMs,
                      timeLeft: formatRemaining(grantMs),
                    }
                  : d
              )
            );
          } else {
            setDevices((prev) => [
              {
                id: `dev-bot-${now}`,
                name: `Guest (${mac.slice(-5)})`,
                mac,
                plan: label,
                down: 14.2,
                up: 3.1,
                timeLeft: formatRemaining(grantMs),
                expiresAt: now + grantMs,
                vowifi: true,
                carrier: 'Spark NZ',
                status: 'active',
                throttled: false,
              },
              ...prev,
            ]);
          }
          addLog(`Concierge unlocked ${mac} via ${label}`, 'ok');
          showToast(`Unlocked ${mac} via ${label}`, 'success', 4800);
        }
      }
    },
    [devices, effectiveVouchers, transactions, nowMs, addLog, showToast]
  );

  const handlePortalConnect = (method: 'online-payment' | 'voucher') => {
    if (method === 'online-payment') {
      showToast('Online payments are not available yet. No charge has been made; use a valid voucher for this test portal.', 'info', 5200);
      return;
    }
    if (!termsAccepted) {
      showToast('Please accept the Fair Use & Privacy Terms first', 'error');
      return;
    }
    setPortalStatus('processing');
    setTimeout(() => {
      const planMap = {
        hour: { label: '2h Express ($2)', price: 2, time: '02h 00m', ms: 2 * 3600 * 1000 },
        day: { label: '24h Pass ($5)', price: 5, time: '24h 00m', ms: 24 * 3600 * 1000 },
        week: { label: '1 Week ($15)', price: 15, time: '7d 00h', ms: 7 * 24 * 3600 * 1000 },
      };
      let chosen = planMap[selectedPlan];
      if (method === 'voucher') {
        const clean = voucherCode.trim().toUpperCase();
        const found = effectiveVouchers.find((v) => v.code === clean && v.status === 'active');
        if (!found) {
          setPortalStatus('idle');
          showToast(`Invalid, used, or expired voucher: ${clean || '(empty)'}`, 'error');
          return;
        }
        setVouchers((prev) =>
          prev.map((v) =>
            v.id === found.id
              ? { ...v, status: 'used', redeemedBy: deviceNameInput.trim() || 'Guest Device' }
              : v
          )
        );
        chosen = {
          label: `Voucher (${found.duration})`,
          price: 0,
          time: found.duration,
          ms: found.durationMs || durationLabelToMs(found.duration),
        };
      }

      const now = Date.now();
      const newMac = `DE:AD:${Math.floor(10 + Math.random() * 89)}:${Math.floor(
        10 + Math.random() * 89
      )}:F1:0${Math.floor(Math.random() * 9)}`;
      const newDev: ConnectedDevice = {
        id: `dev-${now}`,
        name: deviceNameInput.trim() || 'New Guest Device',
        mac: newMac,
        plan: chosen.label,
        down: 12.4,
        up: 3.1,
        timeLeft: chosen.time,
        expiresAt: now + chosen.ms,
        vowifi: true,
        carrier: 'Spark NZ',
        status: 'active',
        throttled: false,
      };
      setDevices((prev) => [newDev, ...prev]);
      if (chosen.price > 0) {
        const orderId = `PP-${Math.floor(10000 + Math.random() * 89999)}X`;
        const issuedCode = `SL-${Math.floor(1000 + Math.random() * 8999)}`;
        setTransactions((prev) => [
          {
            id: orderId,
            device: newDev.name,
            plan: chosen.label,
            amount: chosen.price,
            method: 'PayPal',
            time: 'Just now',
            createdAt: now,
            status: 'COMPLETED',
          },
          ...prev,
        ]);
        setVouchers((prev) => [
          {
            id: `v-auto-${now}`,
            code: issuedCode,
            duration: chosen.label,
            durationMs: chosen.ms,
            status: 'used',
            created: 'Just now',
            createdAt: now,
            expiresAt: now + chosen.ms,
            redeemedBy: newDev.name,
          },
          ...prev,
        ]);

        const cleanReceiptEmail = portalEmail.trim().toLowerCase();
        if (cleanReceiptEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanReceiptEmail)) {
          setPortalReceiptStatus(`Generating PDF ticket ${issuedCode} for ${cleanReceiptEmail}…`);
          fetch('/api/dispatch/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: cleanReceiptEmail,
              code: issuedCode,
              duration: chosen.label,
              guestName: newDev.name,
              note: `PayPal order ${orderId}`,
              priceNzd: chosen.price,
              attachPdf: true,
            }),
          })
            .then((r) => r.json())
            .then((res: { sent?: boolean; pdfFilename?: string; reason?: string }) => {
              if (res.sent) {
                setPortalReceiptStatus(`PDF voucher (${res.pdfFilename}) emailed to ${cleanReceiptEmail}.`);
                addLog(`Emailed PDF voucher ${issuedCode} to ${cleanReceiptEmail} via Resend`, 'ok');
              } else {
                setPortalReceiptStatus(
                  `Voucher ${issuedCode} ready — Resend keys not set yet (download PDF from Vouchers tab).`
                );
              }
            })
            .catch(() => {
              setPortalReceiptStatus(`Voucher ${issuedCode} issued — email relay temporarily unreachable.`);
            });
        } else {
          setPortalReceiptStatus(null);
        }
      } else {
        setPortalReceiptStatus(null);
      }
      addLog(`Authorized ${newDev.name} (${chosen.label})`, 'ok');
      setPortalStatus('connected');
      showToast(`Authorized ${newDev.name} on Starlink Gateway`);
    }, 800);
  };

  const navItems: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Live Admin', icon: Activity },
    { id: 'satellites', label: 'Satellites', icon: Orbit },
    { id: 'agents', label: 'AI Agents', icon: Cpu },
    { id: 'network', label: 'Nodes', icon: Server },
    { id: 'workspace', label: 'Workspace', icon: ShieldCheck },
    { id: 'vouchers', label: 'Vouchers', icon: Ticket },
    { id: 'payments', label: 'PayPal', icon: Receipt },
    { id: 'qos', label: 'VoWiFi', icon: PhoneCall },
    { id: 'portal', label: 'Portal', icon: Smartphone },
    { id: 'manual', label: 'Manual', icon: BookOpen },
  ];

  const currentWeatherLabel = weather ? decodeWmoWeatherCode(weather.current.weatherCode).label : null;

  if (window.location.pathname === '/reset-password') return <PasswordResetView />;

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 md:pb-8 dark:bg-[#06090F] dark:text-slate-100">
      <ToastBanner toast={toast} />
      <QrVoucherModal
        voucher={qrModalVoucher}
        adminPhones={alertThresholds.adminAlertPhones}
        onClose={() => setQrModalVoucher(null)}
        onCopy={(code, label) => copyText(code, label || code)}
        onDispatched={(channel, recipient, code) => {
          addLog(
            `Voucher ${code} prepared/dispatched via ${channel.toUpperCase()} to ${recipient}`,
            'ok'
          );
          showToast(`${channel.toUpperCase()} ready for ${recipient}`, 'info');
        }}
      />
      <BatchVoucherPrintModal
        vouchers={selectedVouchersForPrint}
        open={batchPrintOpen}
        onClose={() => setBatchPrintOpen(false)}
      />
      <SatelliteSearchModal
        open={addSatModalOpen}
        onClose={() => setAddSatModalOpen(false)}
        onAddSatellite={handleAddCustomSatellite}
        existingNoradIds={existingNoradIds}
      />

      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#06090F]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
          >
            <Radio className="h-4 w-4 text-sky-500 dark:text-sky-400" />
            <span>SkyLink Command</span>
          </button>

          <nav aria-label="Primary" className="hidden items-center gap-3 font-medium md:flex lg:gap-5 text-xs lg:text-sm">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'portal') setPortalStatus('idle');
                  }}
                  className={`relative py-4 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                  {active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-500 dark:bg-sky-400" />}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${isDark ? 'light' : 'dark'} theme`}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-700/80 dark:bg-[#0D131F] dark:text-slate-300 dark:hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 whitespace-nowrap dark:border-slate-700/80 dark:bg-[#0D131F] dark:text-slate-200 dark:hover:text-white"
            >
              {isPaused ? (
                <Play className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              ) : (
                <Pause className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
              )}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Live Threshold Alert Banner */}
        {activeAlerts.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <span className="font-semibold">Alert:</span>
            <span>{activeAlerts.join(' · ')}</span>
          </div>
        )}

        {/* VIEW 1: LIVE ADMIN DASHBOARD */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Live Orbital Tracking + Radar + Forecast Overlay */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800/80">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Satellite Telemetry &amp; Tracking
                  </h2>
                  <span aria-hidden="true">·</span>
                  <span>
                    {satellites.filter((s) => s.source === 'celestrak').length}/{satellites.length || 6} live CelesTrak
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {station.name} {weather ? `${weather.current.tempC.toFixed(1)}°C (${currentWeatherLabel})` : 'Loading…'}
                    {spaceWeather ? ` · Kp ${spaceWeather.kpIndex.toFixed(1)}` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select NZ ground station"
                    value={stationId}
                    onChange={(e) => setStationId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-slate-200"
                  >
                    {NZ_GROUND_STATIONS.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setAddSatModalOpen(true)}
                    className="flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-500 dark:text-sky-400 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Sat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      fetchTles(true);
                      fetchWeather(stationId, true);
                      fetchNzGrid(true);
                      fetchRadar();
                      fetchSpaceWeather();
                    }}
                    disabled={tleLoading || weatherLoading}
                    className="flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300 dark:hover:text-white whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${tleLoading || weatherLoading ? 'animate-spin' : ''}`} />
                    Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('satellites')}
                    className="flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-500 dark:text-sky-400 whitespace-nowrap"
                  >
                    3D / Passes
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <NzOrbitalMap
                    satellites={satellites}
                    liveStates={liveSatStates}
                    groundTracks={groundTracks}
                    selectedId={selectedSatId}
                    onSelect={setSelectedSatId}
                    station={station}
                    showAllTracks
                    nzGrid={nzGrid}
                    radarManifest={radarManifest}
                    theme={theme}
                    palette={mapPalette}
                    onTogglePalette={() =>
                      setMapPalette((p) => (p === 'nightvision' ? 'standard' : 'nightvision'))
                    }
                    nvgConfig={nvgConfig}
                    onChangeNvgConfig={setNvgConfig}
                    alertRangeKm={alertThresholds.satRangeKm}
                    alertSatIds={alertSatIds}
                    initialViewport="nz"
                    initialOverlay="radar"
                    compact
                  />
                </div>

                <div className="flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Real-Time Orbital Metrics ({station.name})
                    </div>
                    <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 dark:divide-slate-800/70 dark:border-slate-800/80 dark:bg-[#080C15]">
                      {satellites.map((sat) => {
                        const st = liveSatStates[sat.id];
                        const active = sat.id === selectedSatId;
                        return (
                          <button
                            key={sat.id}
                            type="button"
                            onClick={() => setSelectedSatId(sat.id)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                              active
                                ? 'bg-sky-100/70 dark:bg-slate-800/70'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: SAT_COLORS[sat.id] || '#38BDF8' }}
                              />
                              <div className="min-w-0">
                                <div className="truncate font-medium text-slate-900 dark:text-white">{sat.name}</div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {sat.source === 'celestrak' ? 'Live' : sat.source === 'custom' ? 'Custom' : 'Shell'} ·{' '}
                                  {st?.valid ? formatCoord(st.lat, 'N', 'S') : '—'}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums">
                              <div className="text-slate-900 dark:text-slate-100">
                                {st?.valid ? `${Math.round(st.altKm)}km · ${st.velocityKmS.toFixed(1)}` : '—'}
                              </div>
                              <div className={`text-[10px] ${st?.isVisible ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                {st?.valid ? `El ${st.elevationDeg.toFixed(0)}° · ${Math.round(st.rangeKm)}km` : '—'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800/80 dark:bg-[#080C15]">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                        <CloudRain className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                        {station.name} Link Margin
                      </span>
                      <span
                        className={
                          weather?.linkImpact.risk === 'Elevated'
                            ? 'text-rose-500 dark:text-rose-400'
                            : weather?.linkImpact.risk === 'Moderate'
                              ? 'text-amber-500 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {weather ? weather.linkImpact.risk : '—'}
                      </span>
                    </div>
                    {weather && (
                      <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[11px] text-slate-700 tabular-nums dark:text-slate-300">
                        <div>
                          <div className="font-sans text-[10px] text-slate-400 dark:text-slate-500">Cloud</div>
                          <div>{weather.current.cloudPct}%</div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-slate-400 dark:text-slate-500">Wind</div>
                          <div>{Math.round(weather.current.windKmh)} km/h</div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-slate-400 dark:text-slate-500">Fade</div>
                          <div>{weather.linkImpact.fadeDb.toFixed(2)} dB</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* KPI Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                title="Live Throughput"
                value={`${totalDown} Mbps`}
                sub={`Upload ${totalUp} Mbps`}
                icon={Zap}
                accent="sky"
              />
              <StatCard
                title="Starlink Latency"
                value={`${latest.latency} ms`}
                sub={qosSettings.sqmEnabled ? 'SQM Active (Low Jitter)' : 'Warning: Bufferbloat Risk'}
                icon={Signal}
                accent={latest.latency < alertThresholds.latencyMs ? 'emerald' : 'amber'}
              />
              <StatCard
                title="Active Devices / Calls"
                value={`${activeDevices.length} online`}
                sub={`${activeCalls} live Wi-Fi calls`}
                icon={Users}
                accent="indigo"
              />
              <StatCard
                title="Net Revenue (NZD)"
                value={`$${completedRevenue.toFixed(2)}`}
                sub={`Avg ticket $${avgOrderValue.toFixed(2)}`}
                icon={DollarSign}
                accent="emerald"
              />
            </div>

            {/* Charts + Event Log */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Gateway Throughput &amp; Latency
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Starlink Priority · Bypass Mode · New Zealand
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="text-sky-600 dark:text-sky-400">↓ {latest.download} Mbps</span>
                    <span className="text-indigo-600 dark:text-indigo-400">↑ {latest.upload} Mbps</span>
                    <span className="text-emerald-600 dark:text-emerald-400">{latest.latency} ms</span>
                    <button
                      type="button"
                      onClick={() =>
                        exportCsv(
                          telemetry.map((p) => ({
                            time: p.time,
                            downloadMbps: p.download,
                            uploadMbps: p.upload,
                            latencyMs: p.latency,
                            rainFadeDb: p.rainFadeDb ?? (weather ? weather.linkImpact.fadeDb : ''),
                            windGustKmh: p.windGustKmh ?? (weather ? weather.current.windGustKmh : ''),
                            station: p.station || station.name,
                            kpIndex: p.kpIndex ?? (spaceWeather ? spaceWeather.kpIndex : ''),
                          })),
                          `skylink-telemetry-${station.id}.csv`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-sans text-[11px] font-medium text-slate-700 hover:border-sky-500/60 hover:text-sky-600 dark:border-slate-700 dark:bg-[#06090F] dark:text-slate-200 dark:hover:text-sky-300 whitespace-nowrap"
                    >
                      <Download className="h-3 w-3" />
                      Export CSV
                    </button>
                  </div>
                </div>

                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={telemetry} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                      <defs>
                        <linearGradient id="dlGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="ulGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366F1" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                      <XAxis dataKey="time" tick={{ fill: chartTickColor, fontSize: 11 }} minTickGap={22} />
                      <YAxis tick={{ fill: chartTickColor, fontSize: 11 }} />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Area type="monotone" dataKey="download" name="Download (Mbps)" stroke="#0EA5E9" strokeWidth={2} fill="url(#dlGrad)" isAnimationActive={false} />
                      <Area type="monotone" dataKey="upload" name="Upload (Mbps)" stroke="#6366F1" strokeWidth={1.8} fill="url(#ulGrad)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-4 h-28 w-full border-t border-slate-200 pt-4 dark:border-slate-800/80">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={telemetry} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                      <XAxis dataKey="time" hide />
                      <YAxis tick={{ fill: chartTickColor, fontSize: 10 }} unit="ms" />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Line type="monotone" dataKey="latency" name="Latency (ms)" stroke="#10B981" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800/80">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Dish Status &amp; Events</h2>
                  <Orbit className="h-4 w-4 text-sky-500 dark:text-sky-400" />
                </div>

                <dl className="mt-4 space-y-2.5 font-mono text-xs tabular-nums">
                  <div className="flex justify-between">
                    <dt className="font-sans text-slate-500 dark:text-slate-400">Dish Mode</dt>
                    <dd className="text-emerald-600 dark:text-emerald-400">Bypass · Online</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-slate-500 dark:text-slate-400">Obstruction</dt>
                    <dd className="text-slate-900 dark:text-slate-100">0.00%</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-slate-500 dark:text-slate-400">Atmospheric Fade</dt>
                    <dd className="text-slate-900 dark:text-slate-100">
                      {weather ? `${weather.linkImpact.fadeDb.toFixed(2)} dB (${weather.linkImpact.risk})` : 'Nominal'}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-slate-500 dark:text-slate-400">Call Quality Score</dt>
                    <dd className="text-sky-600 dark:text-sky-400">{callQualityScore} / 100</dd>
                  </div>
                </dl>

                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800/80">
                  <div className="mb-2.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                    <span>Recent Events</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          exportCsv(logs as unknown as Record<string, unknown>[], 'skylink-audit-log.csv')
                        }
                        className="text-[11px] font-normal text-sky-600 hover:underline dark:text-sky-400"
                      >
                        Export Log CSV
                      </button>
                      <button
                        type="button"
                        onClick={resetDemoData}
                        className="text-[11px] font-normal text-slate-400 hover:text-rose-500"
                      >
                        Reset Data
                      </button>
                    </div>
                  </div>
                  <ul className="max-h-48 space-y-2 overflow-y-auto text-xs">
                    {logs.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-2.5">
                        <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                          {entry.time}
                        </span>
                        <span
                          className={
                            entry.level === 'ok'
                              ? 'text-slate-800 dark:text-slate-200'
                              : entry.level === 'warn'
                                ? 'text-amber-600 dark:text-amber-300'
                                : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {entry.text}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* Connected Devices Table */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Connected Client Devices</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Live session countdowns saved in browser storage
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search device or MAC..."
                      className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-[#06090F]">
                    {(['all', 'vowifi', 'throttled'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setDeviceFilter(f)}
                        className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                          deviceFilter === f
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {f === 'vowifi' ? 'VoWiFi' : f}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Device</th>
                      <th className="py-2.5 pr-4 font-medium">MAC Address</th>
                      <th className="py-2.5 pr-4 font-medium">Plan</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Down / Up</th>
                      <th className="py-2.5 pr-4 font-medium">Remaining</th>
                      <th className="py-2.5 pr-4 font-medium">VoWiFi</th>
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {filteredDevices.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">
                          {d.name}
                          {d.throttled && (
                            <span className="ml-2 text-[11px] font-normal text-amber-600 dark:text-amber-400">
                              (5 Mbps cap)
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-500 tabular-nums dark:text-slate-400">{d.mac}</td>
                        <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">{d.plan}</td>
                        <td className="py-3 pr-4 text-right font-mono text-slate-800 tabular-nums dark:text-slate-200">
                          {d.down.toFixed(1)} / {d.up.toFixed(1)} Mbps
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-700 tabular-nums dark:text-slate-300">
                          {d.expiresAt ? formatRemaining(d.expiresAt - nowMs) : d.timeLeft}
                        </td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                          {d.vowifi ? `Active · ${d.carrier}` : '—'}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleThrottle(d.id)}
                              className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-amber-500/50 hover:text-amber-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-amber-300"
                            >
                              {d.throttled ? 'Unlimit' : 'Throttle'}
                            </button>
                            <button
                              type="button"
                              onClick={() => kickDevice(d.id)}
                              aria-label={`Disconnect ${d.name}`}
                              className="rounded-md border border-slate-300 p-1 text-slate-500 hover:border-rose-500/50 hover:text-rose-500 dark:border-slate-700 dark:text-slate-400 dark:hover:text-rose-400"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: SATELLITE TELEMETRY & TRACKING */}
        {activeTab === 'satellites' && (
          <SatelliteTelemetryView
            satellites={satellites}
            liveStates={liveSatStates}
            groundTracks={groundTracks}
            selectedSatId={selectedSatId}
            onSelectSat={setSelectedSatId}
            onOpenAddModal={() => setAddSatModalOpen(true)}
            onRemoveCustomSat={handleRemoveCustomSatellite}
            station={station}
            stations={NZ_GROUND_STATIONS}
            onChangeStation={setStationId}
            weather={weather}
            nzGrid={nzGrid}
            radarManifest={radarManifest}
            alertThresholds={alertThresholds}
            alertSatIds={alertSatIds}
            onTestProximityAlert={handleTestProximityAlert}
            theme={theme}
            mapPalette={mapPalette}
            onToggleMapPalette={() =>
              setMapPalette((p) => (p === 'nightvision' ? 'standard' : 'nightvision'))
            }
            nvgConfig={nvgConfig}
            onChangeNvgConfig={setNvgConfig}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            tleLoading={tleLoading}
            lastTleSync={lastTleSync}
            onRefreshAll={() => {
              fetchTles(true);
              fetchWeather(stationId, true);
              fetchNzGrid(true);
              fetchRadar();
              fetchSpaceWeather();
            }}
            onCopy={copyText}
            nowDate={nowDate}
          />
        )}

        {/* VIEW 2B: CENTRAL AI ORCHESTRATOR & 4 SUB-BOTS */}
        {activeTab === 'agents' && (
          <AiHybridAgentView
            messages={aiMessages}
            onSendMessage={(msg) => setAiMessages((prev) => [...prev.slice(-23), msg])}
            onClearMessages={() => {
              setAiMessages([]);
              showToast('Cleared agent conversation history', 'info');
            }}
            onCopy={copyText}
            spaceWeather={spaceWeather}
            onRefreshSpaceWeather={fetchSpaceWeather}
            onBotAction={handleBotClientAction}
            liveContext={{
              stationName: station.name,
              rainFadeDb: weather ? weather.linkImpact.fadeDb : null,
              windGustKmh: weather ? weather.current.windGustKmh : null,
              latencyMs: latest.latency,
              activeClients: activeDevices.length,
              revenueNzd: transactions
                .filter((t) => t.status === 'COMPLETED')
                .reduce((sum, t) => sum + t.amount, 0),
              activeSatCount: satellites.length,
              closestSatSummary,
              activeAlerts,
              recentLogs: logs.slice(0, 6).map((l) => `[${l.time}] ${l.text}`),
            }}
          />
        )}

        {/* CUSTOMER WORKSPACE: tenant-scoped, database-backed read-only view */}
        {activeTab === 'workspace' && <NetworkWorkspaceView />}

        {/* VIEW 3: NETWORK NODES */}
        {activeTab === 'network' && (
          <div className="space-y-6">
            <div className="border-b border-slate-200 pb-4 dark:border-slate-800/80">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Network Hardware Nodes</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Starlink dish modem, core SQM gateway, and UniFi access points
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {nodes.map((node) => (
                <div
                  key={node.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-sky-500 dark:text-sky-400" />
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{node.name}</h3>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {node.role} · <span className="font-mono">{node.ip}</span>
                      </p>
                    </div>
                    <span className={`text-xs font-medium ${node.status === 'online' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500 dark:text-amber-400'}`}>
                      {node.status === 'online' ? 'Online' : 'Rebooting…'}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-200 pt-4 font-mono text-xs tabular-nums dark:border-slate-800/80">
                    <div>
                      <div className="font-sans text-[11px] text-slate-400 dark:text-slate-500">CPU Load</div>
                      <div className="mt-0.5 text-slate-900 dark:text-slate-100">{node.load}%</div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-slate-400 dark:text-slate-500">Temp</div>
                      <div className="mt-0.5 text-slate-900 dark:text-slate-100">{node.temp}</div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-slate-400 dark:text-slate-500">Clients</div>
                      <div className="mt-0.5 text-slate-900 dark:text-slate-100">{node.clients}</div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800/80">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{node.note}</span>
                    <button
                      type="button"
                      disabled={node.status === 'rebooting'}
                      onClick={() => rebootNode(node.id)}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${node.status === 'rebooting' ? 'animate-spin' : ''}`} />
                      Reboot
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VIEW 4: VOUCHERS (LIVE EXPIRY TIMERS & BATCH PRINT) */}
        {activeTab === 'vouchers' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800/80">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Guest Access Vouchers</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Live expiry progress bars, quick-extend top-ups, bulk generation, and A4 QR batch printing
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedVouchersForPrint.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBatchPrintOpen(true)}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Batch Print ({selectedVouchersForPrint.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={selectActiveVouchers}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-200 whitespace-nowrap"
                >
                  Select Active
                </button>
                <button
                  type="button"
                  onClick={clearExpiredVouchers}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-rose-400 hover:text-rose-600 dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-200 dark:hover:text-rose-400 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Expired
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportCsv(
                      effectiveVouchers.map((v) => ({
                        code: v.code,
                        duration: v.duration,
                        status: v.status,
                        createdAt: new Date(v.createdAt).toISOString(),
                        expiresAt: new Date(v.expiresAt).toISOString(),
                        redeemedBy: v.redeemedBy || '',
                      })),
                      'skylink-vouchers.csv'
                    )
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-200 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {/* Voucher Inventory KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Active Ready</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                  {effectiveVouchers.filter((v) => v.status === 'active').length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Expiring &lt; 2h</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                  {
                    effectiveVouchers.filter(
                      (v) => v.status === 'active' && v.expiresAt - nowMs <= 2 * 3600 * 1000
                    ).length
                  }
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Redeemed</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-sky-600 tabular-nums dark:text-sky-400">
                  {effectiveVouchers.filter((v) => v.status === 'used').length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Expired</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-rose-500 tabular-nums dark:text-rose-400">
                  {effectiveVouchers.filter((v) => v.status === 'expired').length}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label htmlFor="voucher-duration" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                    Duration
                  </label>
                  <select
                    id="voucher-duration"
                    value={newVoucherDuration}
                    onChange={(e) => setNewVoucherDuration(e.target.value)}
                    className="mt-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                  >
                    <option>2 Hours</option>
                    <option>4 Hours</option>
                    <option>24 Hours</option>
                    <option>1 Week</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="voucher-count" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                    Quantity (1–20)
                  </label>
                  <input
                    id="voucher-count"
                    type="number"
                    min={1}
                    max={20}
                    value={bulkCount}
                    onChange={(e) => setBulkCount(Number(e.target.value))}
                    className="mt-1.5 w-28 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={generateVoucher}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Generate Voucher
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={voucherSearch}
                    onChange={(e) => setVoucherSearch(e.target.value)}
                    placeholder="Filter code or duration..."
                    className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F]"
                  />
                </div>
                <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-[#06090F]">
                  {(['all', 'active', 'used', 'expired'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setVoucherFilter(f)}
                      className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                        voucherFilter === f
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                      <th className="py-2.5 pr-3">
                        <input
                          type="checkbox"
                          checked={filteredVouchers.length > 0 && selectedVoucherIds.size === filteredVouchers.length}
                          onChange={toggleSelectAllVouchers}
                          aria-label="Select all visible vouchers"
                          className="rounded accent-sky-500"
                        />
                      </th>
                      <th className="py-2.5 pr-4 font-medium">Code</th>
                      <th className="py-2.5 pr-4 font-medium">Duration</th>
                      <th className="py-2.5 pr-4 font-medium">Expiry Timer</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {filteredVouchers.map((v) => {
                      const remMs = v.expiresAt - nowMs;
                      const pct =
                        v.status === 'active' && v.durationMs > 0
                          ? Math.max(0, Math.min(100, Math.round((remMs / v.durationMs) * 100)))
                          : 0;
                      const barColor =
                        remMs <= 3600 * 1000 || pct < 15
                          ? 'bg-rose-500'
                          : pct < 35
                            ? 'bg-amber-500'
                            : 'bg-emerald-500';
                      return (
                        <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="py-3 pr-3">
                            <input
                              type="checkbox"
                              checked={selectedVoucherIds.has(v.id)}
                              onChange={() => toggleVoucherSelect(v.id)}
                              aria-label={`Select ${v.code}`}
                              className="rounded accent-sky-500"
                            />
                          </td>
                          <td className="py-3 pr-4 font-mono font-semibold text-sky-600 whitespace-nowrap dark:text-sky-400">
                            {v.code}
                          </td>
                          <td className="py-3 pr-4 text-slate-700 whitespace-nowrap dark:text-slate-200">
                            {v.duration}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {v.status === 'active' ? (
                              <div className="w-36">
                                <div className="flex justify-between text-[11px]">
                                  <span>{formatRemaining(remMs)}</span>
                                  <span className="text-slate-400">{pct}%</span>
                                </div>
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <div
                                    className={`h-full rounded-full transition-all ${barColor}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            <span
                              className={
                                v.status === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : v.status === 'expired'
                                    ? 'text-rose-500 dark:text-rose-400'
                                    : 'text-slate-400 dark:text-slate-500'
                              }
                            >
                              {v.status === 'active'
                                ? 'Active'
                                : v.status === 'expired'
                                  ? 'Expired'
                                  : `Used${v.redeemedBy ? ` · ${v.redeemedBy}` : ''}`}
                            </span>
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {v.status !== 'used' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => extendVoucher(v.id, 2)}
                                    title="Add 2 hours"
                                    className="rounded-md border border-slate-300 px-1.5 py-1 font-mono text-[10px] font-medium text-slate-600 hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-400"
                                  >
                                    +2h
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => extendVoucher(v.id, 24)}
                                    title="Add 24 hours"
                                    className="rounded-md border border-slate-300 px-1.5 py-1 font-mono text-[10px] font-medium text-slate-600 hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-400"
                                  >
                                    +24h
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => setQrModalVoucher(v)}
                                aria-label={`Show QR for ${v.code}`}
                                className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:border-sky-500/60 hover:text-sky-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-sky-400"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => copyText(v.code, v.code)}
                                aria-label={`Copy ${v.code}`}
                                className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteVoucher(v.id)}
                                aria-label={`Delete ${v.code}`}
                                className="rounded-md border border-slate-300 p-1.5 text-slate-500 hover:border-rose-500/60 hover:text-rose-500 dark:border-slate-700 dark:text-slate-400 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 5: PAYPAL LEDGER & REVENUE ANALYTICS */}
        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800/80">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                  Legacy demo ledger · not connected to Revolut
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Daily revenue trend, plan performance breakdown, and NZD ledger
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportCsv(transactions as unknown as Record<string, unknown>[], 'skylink-ledger.csv')
                }
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-200 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                title="Net Revenue (NZD)"
                value={`$${completedRevenue.toFixed(2)}`}
                sub="Completed settlements"
                icon={DollarSign}
                accent="emerald"
              />
              <StatCard
                title="Average Order Value"
                value={`$${avgOrderValue.toFixed(2)}`}
                sub="Per paid guest pass"
                icon={Receipt}
                accent="sky"
              />
              <StatCard
                title="Completed Orders"
                value={String(transactions.filter((t) => t.status === 'COMPLETED').length)}
                sub="Historical demo checkout"
                icon={CheckCircle2}
                accent="indigo"
              />
              <StatCard
                title="Refunded Total"
                value={`$${refundedAmount.toFixed(2)}`}
                sub={`${transactions.filter((t) => t.status === 'REFUNDED').length} reversals`}
                icon={RefreshCw}
                accent="amber"
              />
            </div>

            {/* Revenue & Voucher Analytics Charts */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-white">
                  Revenue Trend (NZD)
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Daily completed pass settlements
                </p>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={revenueTrendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                      <XAxis dataKey="day" tick={{ fill: chartTickColor, fontSize: 11 }} />
                      <YAxis tick={{ fill: chartTickColor, fontSize: 11 }} unit="$" />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Area type="monotone" dataKey="revenue" name="Revenue (NZD)" stroke="#10B981" strokeWidth={2} fill="url(#revGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-white">
                  Revenue by Access Plan
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Contribution across active pass tiers
                </p>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={planBreakdownData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                      <XAxis dataKey="plan" tick={{ fill: chartTickColor, fontSize: 11 }} />
                      <YAxis tick={{ fill: chartTickColor, fontSize: 11 }} unit="$" />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Bar dataKey="revenue" name="Revenue (NZD)" fill="#0EA5E9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-white">
                  Voucher Inventory &amp; Rates
                </h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  {effectiveVouchers.length > 0
                    ? `${Math.round((effectiveVouchers.filter((v) => v.status === 'used').length / effectiveVouchers.length) * 100)}% redeemed`
                    : 'No vouchers'}{' '}
                  ·{' '}
                  {transactions.length > 0
                    ? `${Math.round((transactions.filter((t) => t.status === 'REFUNDED').length / transactions.length) * 100)}% refund rate`
                    : '0% refund rate'}
                </p>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={[
                        {
                          status: 'Active',
                          count: effectiveVouchers.filter((v) => v.status === 'active').length,
                        },
                        {
                          status: 'Used',
                          count: effectiveVouchers.filter((v) => v.status === 'used').length,
                        },
                        {
                          status: 'Expired',
                          count: effectiveVouchers.filter((v) => v.status === 'expired').length,
                        },
                      ]}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                      <XAxis dataKey="status" tick={{ fill: chartTickColor, fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fill: chartTickColor, fontSize: 11 }} />
                      <Tooltip contentStyle={chartTooltipStyle} />
                      <Bar dataKey="count" name="Vouchers" fill="#6366F1" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search order ID or device..."
                    className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F]"
                  />
                </div>
                <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-[#06090F]">
                  {(['all', 'COMPLETED', 'REFUNDED'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTxFilter(f)}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        txFilter === f
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {f === 'all' ? 'All' : f === 'COMPLETED' ? 'Completed' : 'Refunded'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Order ID</th>
                      <th className="py-2.5 pr-4 font-medium">Device</th>
                      <th className="py-2.5 pr-4 font-medium">Plan</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Amount</th>
                      <th className="py-2.5 pr-4 font-medium">Time</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {filteredTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 pr-4 font-mono text-slate-700 dark:text-slate-200">{tx.id}</td>
                        <td className="py-3 pr-4 text-slate-900 dark:text-white">{tx.device}</td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">{tx.plan}</td>
                        <td className="py-3 pr-4 text-right font-mono text-slate-900 tabular-nums dark:text-white">
                          ${tx.amount.toFixed(2)}
                        </td>
                        <td className="py-3 pr-4 text-slate-500 dark:text-slate-400">{tx.time}</td>
                        <td className="py-3 pr-4">
                          <span className={tx.status === 'COMPLETED' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {tx.status === 'COMPLETED' ? 'Completed' : 'Refunded'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          {tx.status === 'COMPLETED' ? (
                            <button
                              type="button"
                              onClick={() => refundTransaction(tx.id)}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-amber-500/60 hover:text-amber-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-amber-300"
                            >
                              Refund
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <PayPalSubscriptionsPanel
              subscriptions={subscriptions}
              onAddSubscription={(sub) => {
                setSubscriptions((prev) => [sub, ...prev.filter((s) => s.id !== sub.id)]);
                addLog(`PayPal subscription ${sub.id} (${sub.planName}) set to ${sub.status}`, 'ok');
              }}
              onUpdateStatus={(id, status) => {
                setSubscriptions((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
                addLog(`PayPal subscription ${id} updated to ${status}`, status === 'ACTIVE' ? 'ok' : 'warn');
                showToast(`Subscription ${id} marked ${status}`, 'info');
              }}
              onNotify={(text) => showToast(text, 'info')}
            />
          </div>
        )}

        {/* VIEW 6: VOWIFI, QOS & ALERT THRESHOLDS */}
        {activeTab === 'qos' && (
          <div className="space-y-6">
            <div className="border-b border-slate-200 pb-4 dark:border-slate-800/80">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                VoWiFi, QoS &amp; Alert Thresholds
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Prioritize Wi-Fi calling across NZ carriers and tune operational alerting thresholds
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-800/90 dark:bg-[#0D131F]">
                <ToggleRow
                  label="SQM / CAKE Queue Management"
                  desc="Eliminates bufferbloat and stabilizes jitter during Starlink handoffs."
                  enabled={qosSettings.sqmEnabled}
                  onToggle={() => toggleQos('sqmEnabled', 'SQM / CAKE')}
                />
                <ToggleRow
                  label="VoWiFi DSCP EF Priority"
                  desc="Places voice packets in the highest hardware WMM/AC_VO queue."
                  enabled={qosSettings.vowifiPriority}
                  onToggle={() => toggleQos('vowifiPriority', 'VoWiFi DSCP EF')}
                />
                <ToggleRow
                  label="IPsec UDP 500 / 4500 Passthrough"
                  desc="Preserves carrier ePDG tunnels for uninterrupted mobile Wi-Fi calling."
                  enabled={qosSettings.udp500_4500}
                  onToggle={() => toggleQos('udp500_4500', 'UDP 500/4500 Passthrough')}
                />
                <ToggleRow
                  label="Disable SIP ALG"
                  desc="Prevents NAT rewriting issues that drop outbound calls after 30 seconds."
                  enabled={qosSettings.disableSipAlg}
                  onToggle={() => toggleQos('disableSipAlg', 'SIP ALG Bypass')}
                />
                <ToggleRow
                  label="802.11r Fast Roaming"
                  desc="Smooth handoff between indoor U6+ and outdoor campground U6 Mesh APs."
                  enabled={qosSettings.fastRoaming80211r}
                  onToggle={() => toggleQos('fastRoaming80211r', '802.11r Fast Roaming')}
                />

                <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800/80">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">Per-Client Fair-Share Cap</span>
                    <span className="font-mono text-sky-600 tabular-nums dark:text-sky-400">
                      {qosSettings.bandwidthCapMbps} Mbps
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={5}
                    value={qosSettings.bandwidthCapMbps}
                    onChange={(e) =>
                      setQosSettings((prev) => ({
                        ...prev,
                        bandwidthCapMbps: Number(e.target.value),
                      }))
                    }
                    className="mt-2.5 w-full accent-sky-500"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Call Quality Index</span>
                    <Gauge className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                  </div>
                  <div className="mt-3 font-mono text-4xl font-semibold text-slate-900 tabular-nums dark:text-white">
                    {callQualityScore}
                    <span className="ml-1 text-base font-normal text-slate-400 dark:text-slate-500">/ 100</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    {callQualityScore >= 90
                      ? 'Optimal configuration for low-latency VoWiFi.'
                      : 'Enable remaining rules to prevent dropouts under load.'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                  <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <PhoneCall className="h-4 w-4 text-sky-500 dark:text-sky-400" />
                    <span>NZ Carrier ePDG Readiness</span>
                  </div>
                  <ul className="space-y-2 text-xs">
                    {['Spark NZ', 'One NZ', '2degrees'].map((name) => (
                      <li key={name} className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800/60">
                        <span className="text-slate-700 dark:text-slate-300">{name}</span>
                        <span className={qosSettings.udp500_4500 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'}>
                          {qosSettings.udp500_4500 ? 'Ready' : 'Blocked'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
                  <h3 className="mb-3 text-xs font-semibold text-slate-900 dark:text-white">
                    Alert Thresholds
                  </h3>
                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Latency Alert</span>
                        <span className="font-mono tabular-nums">{alertThresholds.latencyMs} ms</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={150}
                        step={5}
                        value={alertThresholds.latencyMs}
                        onChange={(e) =>
                          setAlertThresholds((p) => ({ ...p, latencyMs: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-sky-500"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Rain-Fade Alert</span>
                        <span className="font-mono tabular-nums">{alertThresholds.rainFadeDb.toFixed(1)} dB</span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={6}
                        step={0.5}
                        value={alertThresholds.rainFadeDb}
                        onChange={(e) =>
                          setAlertThresholds((p) => ({ ...p, rainFadeDb: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-sky-500"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Wind Gust Alert</span>
                        <span className="font-mono tabular-nums">{alertThresholds.windGustKmh} km/h</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        step={5}
                        value={alertThresholds.windGustKmh}
                        onChange={(e) =>
                          setAlertThresholds((p) => ({ ...p, windGustKmh: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-sky-500"
                      />
                    </div>
                    <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                      <ToggleRow
                        label="Satellite Pass Alerts"
                        desc="Toast + log entry on proximity entry"
                        enabled={alertThresholds.satAlertsEnabled}
                        onToggle={() =>
                          setAlertThresholds((p) => ({ ...p, satAlertsEnabled: !p.satAlertsEnabled }))
                        }
                      />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Ground Proximity Range</span>
                        <span className="font-mono tabular-nums">{alertThresholds.satRangeKm} km</span>
                      </div>
                      <input
                        type="range"
                        min={150}
                        max={1200}
                        step={50}
                        value={alertThresholds.satRangeKm}
                        onChange={(e) =>
                          setAlertThresholds((p) => ({ ...p, satRangeKm: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-amber-500"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Elevation Trigger</span>
                        <span className="font-mono tabular-nums">{alertThresholds.satElevationDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={45}
                        step={1}
                        value={alertThresholds.satElevationDeg}
                        onChange={(e) =>
                          setAlertThresholds((p) => ({ ...p, satElevationDeg: Number(e.target.value) }))
                        }
                        className="mt-1 w-full accent-amber-500"
                      />
                    </div>
                    <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                      <ToggleRow
                        label="Telegram Auto-Alerts"
                        desc="Push proximity & NOAA updates via /api/telegram/alert"
                        enabled={alertThresholds.telegramAutoAlerts !== false}
                        onToggle={() =>
                          setAlertThresholds((p) => ({
                            ...p,
                            telegramAutoAlerts: p.telegramAutoAlerts === false ? true : false,
                          }))
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const msg = `Test alert from SkyLink Command (${station.name}) · SWPC Kp ${
                            spaceWeather ? spaceWeather.kpIndex.toFixed(1) : '—'
                          } · ${alertThresholds.satRangeKm} km perimeter armed.`;
                          fetch('/api/telegram/alert', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ kind: 'test', text: msg }),
                          })
                            .then((r) => r.json())
                            .then((res: { delivered?: boolean; status?: string; reason?: string }) => {
                              if (res.delivered) {
                                addLog('Sent test alert to Telegram bot chat', 'ok');
                                showToast('Test alert delivered to Telegram chat');
                              } else {
                                showToast(
                                  res.reason || `Telegram status: ${res.status || 'not configured'}`,
                                  'info',
                                  5200
                                );
                              }
                            })
                            .catch(() => showToast('Unable to reach Telegram alert route', 'error'));
                        }}
                        className="mt-2.5 w-full rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                      >
                        Send Test Telegram Alert
                      </button>
                    </div>

                    {/* Oppo A6X Android SMS Notification Webhook Controls */}
                    <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                          <Smartphone className="h-3.5 w-3.5 text-amber-500" />
                          {oppoStatus?.deviceLabel || 'Oppo A6X'} Android SMS
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                            oppoStatus?.webhookConfigured
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {oppoStatus?.webhookConfigured ? 'WEBHOOK ACTIVE' : 'ENV NEEDED'}
                        </span>
                      </div>

                      <ToggleRow
                        label="Oppo A6X Auto-SMS Alerts"
                        desc="Text admin phones on satellite proximity passes via /api/oppo-sms/notify"
                        enabled={Boolean(alertThresholds.oppoSmsAutoAlert)}
                        onToggle={() =>
                          setAlertThresholds((p) => ({
                            ...p,
                            oppoSmsAutoAlert: !p.oppoSmsAutoAlert,
                          }))
                        }
                      />

                      <div>
                        <label
                          htmlFor="oppo-admin-phones"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
                        >
                          Admin Phone Number(s) (NZ or E.164)
                        </label>
                        <input
                          id="oppo-admin-phones"
                          type="text"
                          value={alertThresholds.adminAlertPhones || ''}
                          onChange={(e) =>
                            setAlertThresholds((p) => ({ ...p, adminAlertPhones: e.target.value }))
                          }
                          placeholder="021 123 4567, +64271234567"
                          className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                        />
                        {oppoStatus && oppoStatus.adminPhoneCount > 0 && (
                          <div className="mt-1 font-mono text-[10px] text-slate-400">
                            Server defaults: {oppoStatus.adminPhonesMasked.join(', ')}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const msg = `Test satellite warning (${station.name}) · ${alertThresholds.satRangeKm} km / ${alertThresholds.satElevationDeg}° armed.`;
                          fetch('/api/oppo-sms/notify', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              kind: 'test',
                              recipients: alertThresholds.adminAlertPhones || '',
                              message: msg,
                            }),
                          })
                            .then((r) => r.json())
                            .then((res: { delivered?: boolean; deliveredCount?: number; recipientCount?: number; status?: string; reason?: string; device?: string }) => {
                              if (res.delivered) {
                                addLog(
                                  `Sent test ${res.device || 'Oppo A6X'} SMS to ${res.deliveredCount}/${res.recipientCount} admin phone(s)`,
                                  'ok'
                                );
                                showToast(`Test SMS sent via ${res.device || 'Oppo A6X'} webhook!`);
                              } else {
                                showToast(
                                  res.reason || `Oppo A6X status: ${res.status || 'not configured'}`,
                                  'info',
                                  5600
                                );
                              }
                            })
                            .catch(() => showToast('Unable to reach Oppo A6X SMS route', 'error'));
                        }}
                        className="w-full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                      >
                        Send Test {oppoStatus?.deviceLabel || 'Oppo A6X'} SMS
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 7: GUEST CAPTIVE PORTAL SIMULATOR */}
        {activeTab === 'portal' && (
          <div className="mx-auto max-w-lg py-4 space-y-3">
            {broadcastNotice && (
              <div
                className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  broadcastNotice.alertType === 'push_weather_warning'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      {broadcastNotice.alertType === 'push_weather_warning'
                        ? 'Local Weather Advisory'
                        : 'Network Notice'}{' '}
                      <span className="font-mono text-[10px] font-normal opacity-75">
                        · {broadcastNotice.createdAt}
                      </span>
                    </div>
                    <p className="mt-0.5 leading-snug">{broadcastNotice.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBroadcastNotice(null)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium opacity-75 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            )}
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#0D131F]">
              <div className="flex items-center gap-3 border-b border-slate-200 pb-4 dark:border-slate-800/80">
                <Wifi className="h-5 w-5 text-sky-500 dark:text-sky-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">SkyLink Guest Wi-Fi</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    High-speed Starlink internet · VoWiFi calling supported
                  </p>
                </div>
              </div>

              {portalStatus === 'connected' ? (
                <div className="py-8 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500 dark:text-emerald-400" />
                  <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">You are connected</h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {deviceNameInput || 'Your device'} has been authorized on the gateway.
                  </p>
                  {portalReceiptStatus && (
                    <p className="mt-2 rounded-lg border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-300">
                      {portalReceiptStatus}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('dashboard')}
                    className="mt-5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    View in Live Admin
                  </button>
                </div>
              ) : (
                <div className="mt-5 space-y-5">
                  <div>
                    <label htmlFor="guest-device-name" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Device Name
                    </label>
                    <input
                      id="guest-device-name"
                      type="text"
                      value={deviceNameInput}
                      onChange={(e) => setDeviceNameInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                    />
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Select Access Plan (NZD)
                      </span>
                      <div className="flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[10px] dark:border-slate-800 dark:bg-[#06090F]">
                        <button
                          type="button"
                          onClick={() => setPortalMode('one-time')}
                          className={`rounded px-2 py-0.5 font-medium transition-colors ${
                            portalMode === 'one-time'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                              : 'text-slate-500'
                          }`}
                        >
                          One-Time Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => setPortalMode('subscription')}
                          className={`rounded px-2 py-0.5 font-medium transition-colors ${
                            portalMode === 'subscription'
                              ? 'bg-white text-sky-600 shadow-sm dark:bg-slate-800 dark:text-sky-400'
                              : 'text-slate-500'
                          }`}
                        >
                          Auto-Renew
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(portalMode === 'one-time'
                        ? [
                            { id: 'hour' as const, label: '2 Hours', price: '$2' },
                            { id: 'day' as const, label: '24 Hours', price: '$5' },
                            { id: 'week' as const, label: '1 Week', price: '$15' },
                          ]
                        : [
                            { id: 'hour' as const, label: 'Weekly Auto', price: '$12/wk' },
                            { id: 'day' as const, label: 'Camper Auto', price: '$39/mo' },
                            { id: 'week' as const, label: 'Family Auto', price: '$59/mo' },
                          ]
                      ).map((plan) => (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => setSelectedPlan(plan.id)}
                          className={`rounded-lg border p-3 text-center transition-colors ${
                            selectedPlan === plan.id
                              ? 'border-sky-500 bg-sky-500/15 text-slate-900 dark:text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-[#080C15] dark:text-slate-400'
                          }`}
                        >
                          <div className="text-xs font-medium">{plan.label}</div>
                          <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                            {plan.price}
                          </div>
                        </button>
                      ))}
                    </div>
                    {portalMode === 'subscription' && (
                      <p className="mt-2 text-[11px] text-sky-600 dark:text-sky-400">
                        Subscription billing is being rebuilt for Revolut. Live billing is not enabled. Open the{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('payments')}
                          className="font-semibold underline"
                        >
                          Billing setup tab
                        </button>
                        .
                      </p>
                    )}
                  </div>

                  <div className="border-t border-slate-200 pt-4 dark:border-slate-800/80">
                    <label htmlFor="voucher-input" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Or Redeem Voucher Code
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="voucher-input"
                        type="text"
                        placeholder="e.g. NZ-FREE-WIFI"
                        value={voucherCode}
                        onChange={(e) => setVoucherCode(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs uppercase placeholder-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={portalStatus === 'processing'}
                        onClick={() => handlePortalConnect('voucher')}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 whitespace-nowrap"
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        Apply
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="portal-receipt-email" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Receipt Email for Auto PDF Voucher Ticket (optional)
                    </label>
                    <input
                      id="portal-receipt-email"
                      type="email"
                      value={portalEmail}
                      onChange={(e) => setPortalEmail(e.target.value)}
                      placeholder="you@example.com (optional voucher receipt email)"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 rounded accent-sky-500"
                    />
                    <span>I accept the Fair Use &amp; Privacy Terms for this Starlink hotspot.</span>
                  </label>

                  <button
                    type="button"
                    disabled={true}
                    onClick={() => handlePortalConnect('online-payment')}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                  >
                    <CreditCard className="h-4 w-4" />
                    {portalStatus === 'processing' ? 'Preparing…' : 'Online payment unavailable'}
                  </button>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Protected session · Spark, One NZ, and 2degrees VoWiFi ready</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'manual' && (
          <OperationsManualView
            station={station}
            theme={theme}
            rainFadeDb={weather?.linkImpact.fadeDb ?? 0.45}
            onCopy={copyText}
          />
        )}
      </main>

      {/* Mobile Field-Operator Bottom Navigation (All 8 tabs scrollable) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-0.5 overflow-x-auto border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-[#06090F]/95"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const shortLabel =
            item.id === 'dashboard'
              ? 'Live'
              : item.id === 'satellites'
                ? 'Sats'
                : item.id === 'agents'
                  ? 'AI'
                  : item.id === 'vouchers'
                    ? 'Codes'
                    : item.id === 'payments'
                      ? 'Pay'
                      : item.id === 'manual'
                        ? 'Docs'
                        : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                if (item.id === 'portal') setPortalStatus('idle');
              }}
              className={`flex min-w-[54px] shrink-0 flex-1 flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
