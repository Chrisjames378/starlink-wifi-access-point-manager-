export type AppTab =
  | 'dashboard'
  | 'satellites'
  | 'agents'
  | 'network'
  | 'workspace'
  | 'vouchers'
  | 'payments'
  | 'qos'
  | 'portal'
  | 'manual';

export type WeatherOverlayMode =
  | 'none'
  | 'radar'
  | 'heatmap'
  | 'cloud'
  | 'rain'
  | 'wind'
  | 'temp'
  | 'pressure';

export type MapViewportMode = 'regional' | 'nz';

export type GlobeViewMode = '2d' | '3d' | '4d';

export type ThemeMode = 'dark' | 'light';

export type MapPalette = 'standard' | 'nightvision';

export type NvgPhosphorColor = 'green' | 'amber' | 'white';

export interface NvgConfig {
  phosphor: NvgPhosphorColor;
  brightness: number; // 70..160 (%)
  scanlineIntensity: number; // 0..100 (%)
  vignette: boolean;
}

export interface ConnectedDevice {
  id: string;
  name: string;
  mac: string;
  plan: string;
  down: number;
  up: number;
  timeLeft: string;
  expiresAt: number;
  vowifi: boolean;
  carrier: string;
  status: 'active' | 'disconnected';
  throttled: boolean;
}

export interface VoucherItem {
  id: string;
  code: string;
  duration: string;
  durationMs: number;
  status: 'active' | 'used' | 'expired';
  created: string;
  createdAt: number;
  expiresAt: number;
  redeemedBy?: string;
}

export interface TransactionItem {
  id: string;
  device: string;
  plan: string;
  amount: number;
  method: string;
  time: string;
  createdAt: number;
  status: 'COMPLETED' | 'REFUNDED';
}

export interface NetworkNode {
  id: string;
  name: string;
  role: string;
  ip: string;
  status: 'online' | 'rebooting';
  load: number;
  temp: string;
  clients: number;
  note: string;
}

export interface LogEntry {
  id: string;
  time: string;
  level: 'ok' | 'info' | 'warn';
  text: string;
}

export interface TelemetryPoint {
  time: string;
  download: number;
  upload: number;
  latency: number;
  rainFadeDb?: number;
  windGustKmh?: number;
  station?: string;
  clients?: number;
  kpIndex?: number;
}

export interface QosSettings {
  sqmEnabled: boolean;
  vowifiPriority: boolean;
  udp500_4500: boolean;
  disableSipAlg: boolean;
  fastRoaming80211r: boolean;
  bandwidthCapMbps: number;
}

export interface AlertThresholds {
  latencyMs: number;
  rainFadeDb: number;
  windGustKmh: number;
  satAlertsEnabled: boolean;
  satRangeKm: number;
  satElevationDeg: number;
  telegramAutoAlerts?: boolean;
  oppoSmsAutoAlert?: boolean;
  adminAlertPhones?: string;
}

export interface OppoSmsStatusPayload {
  webhookConfigured: boolean;
  deviceLabel: string;
  adminPhoneCount: number;
  adminPhonesMasked: string[];
  notifyPath: string;
}

export interface DocsSyncStatusPayload {
  notionConfigured: boolean;
  notionParentConfigured: boolean;
  basecampConfigured: boolean;
  filesAvailable: Array<{
    id: 'readme' | 'manual' | 'notion' | 'basecamp';
    filename: string;
    label: string;
    format: string;
    exists: boolean;
    bytes: number;
  }>;
}

export interface ToastState {
  msg: string;
  type: 'success' | 'info' | 'error';
}

export interface SatelliteTle {
  id: string;
  noradId: number;
  name: string;
  shortLabel?: string;
  designation: string;
  group: 'starlink' | 'noaa' | 'custom';
  mission: string;
  downlink: string;
  nominalFreqMhz?: number;
  line1: string;
  line2: string;
  source: 'celestrak' | 'ephemeris' | 'custom';
  sourceNote: string;
  fetchedAt: string;
  isCustom?: boolean;
}

export interface NzStation {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  altKm: number;
}

export interface SatelliteLiveState {
  id: string;
  lat: number;
  lon: number;
  altKm: number;
  velocityKmS: number;
  azimuthDeg: number;
  elevationDeg: number;
  rangeKm: number;
  groundDistanceKm: number;
  rangeRateKmS: number;
  footprintRadiusKm: number;
  inclinationDeg: number;
  orbitalPeriodMin: number;
  isVisible: boolean;
  valid: boolean;
}

export interface OrbitalTrackPoint {
  lat: number;
  lon: number;
}

export interface SkyPlotPoint {
  azimuthDeg: number;
  elevationDeg: number;
  time: Date;
}

export interface SatellitePass {
  aosTime: Date;
  tcaTime: Date;
  losTime: Date;
  maxElevationDeg: number;
  durationSec: number;
  aosAzimuthDeg: number;
  losAzimuthDeg: number;
  points: SkyPlotPoint[];
}

export interface ElevationCurvePoint {
  timeLabel: string;
  offsetMin: number;
  elevationDeg: number;
  rangeKm: number;
}

export interface NzWeatherPayload {
  station: NzStation;
  source: 'open-meteo';
  updatedAt: string;
  current: {
    observedAt: string;
    tempC: number;
    feelsLikeC: number;
    humidityPct: number;
    precipMm: number;
    weatherCode: number;
    cloudPct: number;
    pressureHpa: number;
    windKmh: number;
    windDirDeg: number;
    windGustKmh: number;
  };
  linkImpact: {
    fadeDb: number;
    risk: 'Nominal' | 'Moderate' | 'Elevated';
    note: string;
  };
  hourly24: Array<{
    time: string;
    isoTime: string;
    tempC: number;
    rainProb: number;
    precipMm: number;
    cloudPct: number;
    pressureHpa: number;
    windKmh: number;
    windDirDeg?: number;
    weatherCode: number;
  }>;
  daily7: Array<{
    date: string;
    weatherCode: number;
    tempMaxC: number;
    tempMinC: number;
    precipSumMm: number;
    rainProbMax: number;
    windMaxKmh: number;
  }>;
}

export interface NzGridFrame {
  time: string;
  tempC: number;
  precipMm: number;
  rainProb: number;
  cloudPct: number;
  pressureHpa: number;
  windKmh: number;
  windDirDeg: number;
  weatherCode: number;
}

export interface NzGridPayload {
  source: 'open-meteo';
  updatedAt: string;
  observedAt: string;
  hours: string[];
  stations: Array<NzStation & { frames: NzGridFrame[] }>;
}

export interface RadarManifest {
  source: 'rainviewer';
  generated: number;
  frames: Array<{ time: number }>;
}

export type AiAgentRole = 'auto' | 'triage' | 'ops' | 'weather' | 'revenue';

export type AiModelProfile = 'hybrid' | 'groq-fast' | 'openai-deep' | 'local-tools';

export interface AiProviderStatus {
  openai: { configured: boolean; model: string; models?: string[]; strength: string };
  groq: { configured: boolean; model: string; models?: string[]; strength: string };
  hybridActive: boolean;
}

export interface BotToolEvent {
  tool:
    | 'manage_hotspot_access'
    | 'get_satellite_pass_and_weather'
    | 'check_starlink_telemetry'
    | 'broadcast_noaa_alert'
    | 'send_voucher_dispatch';
  botLabel: string;
  args: Record<string, unknown>;
  status: 'ok' | 'requires_info' | 'daemon_offline' | 'not_configured';
  summary: string;
}

export interface SpaceWeatherPayload {
  source: 'noaa-swpc';
  observedAt: string;
  kpIndex: number;
  stormLevel: 'G0 Quiet' | 'G1 Minor' | 'G2 Moderate' | 'G3 Strong' | 'G4 Severe' | 'G5 Extreme';
  alertActive: boolean;
  recent: Array<{ time: string; kp: number }>;
}

export interface BotStatusPayload {
  bots: Array<{
    tool: BotToolEvent['tool'];
    name: string;
    role: string;
    status: 'ready' | 'simulated' | 'partial';
    note: string;
  }>;
  channels: {
    captivePortal: boolean;
    telegram: boolean;
    discord: boolean;
    smsRelay?: boolean;
    emailRelay?: boolean;
    paypalLive?: boolean;
  };
  defaultStation: { name: string; lat: number; lon: number };
}

export interface BroadcastNotice {
  id: string;
  alertType: 'push_weather_warning' | 'push_network_notice';
  message: string;
  channel: 'captive_portal' | 'telegram' | 'all';
  createdAt: string;
}

export interface PayPalPlanSpec {
  id: string;
  name: string;
  billingCycle: 'week' | 'month';
  priceNzd: number;
  description: string;
  paypalPlanIdConfigured: boolean;
}

export interface PayPalStatusPayload {
  configured: boolean;
  mode: 'sandbox' | 'live';
  webhookConfigured: boolean;
  plans: PayPalPlanSpec[];
}

export interface PayPalSubscriptionItem {
  id: string;
  subscriberName: string;
  email: string;
  planId: string;
  planName: string;
  billingCycle: 'week' | 'month';
  amountNzd: number;
  status: 'ACTIVE' | 'APPROVAL_PENDING' | 'SUSPENDED' | 'CANCELLED';
  source: 'paypal-live' | 'local-record';
  startedAt: string;
  nextBilling: string;
}

export interface SystemHealthPayload {
  ok: boolean;
  timestamp: string;
  ai: AiProviderStatus;
  telegram: { configured: boolean; webhookSecretSet: boolean };
  discord: { configured: boolean };
  dispatch: { smsRelayConfigured: boolean; emailRelayConfigured: boolean; nativeFallbackReady: boolean };
  paypal: { configured: boolean; mode: 'sandbox' | 'live'; webhookConfigured: boolean };
  caches: {
    satellitesCached: number;
    celestrakLiveCount: number;
    swpcCached: boolean;
    weatherStationsCached: number;
    radarFramesCached: number;
  };
}

export interface AiMessage {
  id: string;
  sender: 'user' | 'agent';
  text: string;
  role: AiAgentRole;
  provider?: 'openai' | 'groq' | 'local';
  model?: string;
  modelProfile?: AiModelProfile;
  latencyMs?: number;
  mode?: 'live' | 'local-heuristic';
  toolEvents?: BotToolEvent[];
  createdAt: string;
}

