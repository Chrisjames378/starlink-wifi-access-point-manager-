import type {
  AlertThresholds,
  ConnectedDevice,
  LogEntry,
  NetworkNode,
  NzStation,
  TelemetryPoint,
  TransactionItem,
  VoucherItem,
} from '../types';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function createInitialDevices(): ConnectedDevice[] {
  const now = Date.now();
  return [
    {
      id: 'dev-1',
      name: 'Sarah iPhone 15',
      mac: 'A4:83:E7:2B:91:04',
      plan: '24h Pass ($5)',
      down: 18.4,
      up: 4.2,
      timeLeft: '19h 42m',
      expiresAt: now + 19.7 * HOUR_MS,
      vowifi: true,
      carrier: 'Spark NZ',
      status: 'active',
      throttled: false,
    },
    {
      id: 'dev-2',
      name: 'Campervan Router',
      mac: '78:45:58:C1:09:AA',
      plan: '1 Week ($15)',
      down: 64.2,
      up: 9.8,
      timeLeft: '4d 11h',
      expiresAt: now + 4.46 * DAY_MS,
      vowifi: false,
      carrier: '—',
      status: 'active',
      throttled: false,
    },
    {
      id: 'dev-3',
      name: 'Tane Galaxy S24',
      mac: 'BC:F5:AC:88:12:3D',
      plan: '24h Pass ($5)',
      down: 6.1,
      up: 1.5,
      timeLeft: '08h 15m',
      expiresAt: now + 8.25 * HOUR_MS,
      vowifi: true,
      carrier: 'One NZ',
      status: 'active',
      throttled: false,
    },
    {
      id: 'dev-4',
      name: 'MacBook Pro (Work)',
      mac: 'F0:18:98:44:77:E2',
      plan: '1 Week ($15)',
      down: 42.7,
      up: 12.1,
      timeLeft: '6d 03h',
      expiresAt: now + 6.12 * DAY_MS,
      vowifi: false,
      carrier: '—',
      status: 'active',
      throttled: false,
    },
    {
      id: 'dev-5',
      name: 'Liam Pixel 9',
      mac: '3C:28:6D:90:51:B8',
      plan: 'Voucher (Free)',
      down: 2.3,
      up: 0.9,
      timeLeft: '01h 50m',
      expiresAt: now + 1.83 * HOUR_MS,
      vowifi: true,
      carrier: '2degrees',
      status: 'active',
      throttled: false,
    },
  ];
}

export function createInitialVouchers(): VoucherItem[] {
  const now = Date.now();
  return [
    {
      id: 'v-1',
      code: 'NZ-FREE-WIFI',
      duration: '4 Hours',
      durationMs: 4 * HOUR_MS,
      status: 'active',
      created: 'Today, 09:15',
      createdAt: now - 3 * HOUR_MS,
      expiresAt: now + 3 * HOUR_MS + 45 * 60 * 1000,
    },
    {
      id: 'v-2',
      code: 'CAMP-24H-881',
      duration: '24 Hours',
      durationMs: 24 * HOUR_MS,
      status: 'active',
      created: 'Today, 10:02',
      createdAt: now - 2 * HOUR_MS,
      expiresAt: now + 22 * HOUR_MS,
    },
    {
      id: 'v-3',
      code: 'WK-CABIN-402',
      duration: '1 Week',
      durationMs: 7 * DAY_MS,
      status: 'active',
      created: 'Today, 11:20',
      createdAt: now - 45 * 60 * 1000,
      expiresAt: now + 6 * DAY_MS + 23 * HOUR_MS,
    },
    {
      id: 'v-4',
      code: 'CAFE-GUEST-09',
      duration: '2 Hours',
      durationMs: 2 * HOUR_MS,
      status: 'used',
      created: 'Yesterday',
      createdAt: now - DAY_MS,
      expiresAt: now - 22 * HOUR_MS,
      redeemedBy: 'Liam Pixel 9',
    },
  ];
}

export function createInitialTransactions(): TransactionItem[] {
  const now = Date.now();
  return [
    {
      id: 'PP-98418K',
      device: 'Campervan Router',
      plan: '1 Week ($15)',
      amount: 15.0,
      method: 'PayPal',
      time: '10:42 AM',
      createdAt: now - 1.5 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98411B',
      device: 'Sarah iPhone 15',
      plan: '24h Pass ($5)',
      amount: 5.0,
      method: 'PayPal',
      time: '09:18 AM',
      createdAt: now - 3 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98409C',
      device: 'MacBook Pro (Work)',
      plan: '1 Week ($15)',
      amount: 15.0,
      method: 'PayPal',
      time: 'Yesterday',
      createdAt: now - 18 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98404D',
      device: 'Tane Galaxy S24',
      plan: '24h Pass ($5)',
      amount: 5.0,
      method: 'PayPal',
      time: 'Yesterday',
      createdAt: now - 28 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98398M',
      device: 'Kiwi Explorer Van',
      plan: '2h Express ($2)',
      amount: 2.0,
      method: 'PayPal',
      time: '2 days ago',
      createdAt: now - 48 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98391R',
      device: 'Guest Tablet',
      plan: '24h Pass ($5)',
      amount: 5.0,
      method: 'PayPal',
      time: '2 days ago',
      createdAt: now - 54 * HOUR_MS,
      status: 'REFUNDED',
    },
    {
      id: 'PP-98385Z',
      device: 'Nelson Camper',
      plan: '1 Week ($15)',
      amount: 15.0,
      method: 'PayPal',
      time: '3 days ago',
      createdAt: now - 76 * HOUR_MS,
      status: 'COMPLETED',
    },
    {
      id: 'PP-98374Q',
      device: 'Sarah iPad Air',
      plan: '2h Express ($2)',
      amount: 2.0,
      method: 'PayPal',
      time: '4 days ago',
      createdAt: now - 98 * HOUR_MS,
      status: 'COMPLETED',
    },
  ];
}

export const INITIAL_NODES: NetworkNode[] = [
  {
    id: 'node-1',
    name: 'Starlink Dish (Gen 3)',
    role: 'WAN Modem',
    ip: '192.168.100.1',
    status: 'online',
    load: 38,
    temp: '41°C',
    clients: 0,
    note: 'Bypass Mode · 0.00% Obstruction',
  },
  {
    id: 'node-2',
    name: 'UniFi Cloud Gateway Ultra',
    role: 'Core Router / SQM',
    ip: '192.168.1.1',
    status: 'online',
    load: 24,
    temp: '46°C',
    clients: 5,
    note: 'CAKE QoS + VoWiFi DSCP EF',
  },
  {
    id: 'node-3',
    name: 'AP-Main (U6+ Indoor)',
    role: 'Access Point',
    ip: '192.168.1.12',
    status: 'online',
    load: 31,
    temp: '39°C',
    clients: 3,
    note: '802.11r Fast Roaming Active',
  },
  {
    id: 'node-4',
    name: 'AP-Campground (U6 Mesh)',
    role: 'Outdoor Mesh',
    ip: '192.168.1.15',
    status: 'online',
    load: 19,
    temp: '34°C',
    clients: 2,
    note: 'IPX5 Weatherproof · −52 dBm',
  },
];

export const INITIAL_LOGS: LogEntry[] = [
  { id: 'log-1', time: '12:14:02', level: 'ok', text: 'VoWiFi tunnel verified for Spark NZ (UDP 4500)' },
  { id: 'log-2', time: '12:11:45', level: 'info', text: 'PayPal order PP-98418K captured ($15.00 NZD)' },
  { id: 'log-3', time: '12:08:19', level: 'ok', text: 'Starlink satellite handoff completed (29 ms)' },
];

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  latencyMs: 65,
  rainFadeDb: 2.0,
  windGustKmh: 50,
  satAlertsEnabled: true,
  satRangeKm: 300,
  satElevationDeg: 10,
  telegramAutoAlerts: true,
};

export const NZ_GROUND_STATIONS: NzStation[] = [
  { id: 'pukekohe', name: 'Pukekohe', region: 'Franklin / Auckland', lat: -37.2033, lon: 174.9036, altKm: 0.06 },
  { id: 'auckland', name: 'Auckland', region: 'North Island', lat: -36.8485, lon: 174.7633, altKm: 0.03 },
  { id: 'taupo', name: 'Taupō', region: 'Central Plateau', lat: -38.6857, lon: 176.0702, altKm: 0.36 },
  { id: 'wellington', name: 'Wellington', region: 'Lower North Island', lat: -41.2865, lon: 174.7762, altKm: 0.02 },
  { id: 'christchurch', name: 'Christchurch', region: 'Canterbury', lat: -43.5321, lon: 172.6362, altKm: 0.02 },
  { id: 'queenstown', name: 'Queenstown', region: 'Otago', lat: -45.0312, lon: 168.6626, altKm: 0.31 },
  { id: 'dunedin', name: 'Dunedin', region: 'Coastal Otago', lat: -45.8788, lon: 170.5028, altKm: 0.01 },
];

export const QUICK_ADD_SATELLITES = [
  { label: 'ISS (Zarya)', noradId: '25544', mission: 'Space Station · APRS / SSTV' },
  { label: 'Himawari-9', noradId: '41866', mission: 'Geostationary Weather (NZ Primary)' },
  { label: 'Meteor-M2-4', noradId: '59051', mission: 'Polar Weather · LRPT 137.9 MHz' },
  { label: 'MetOp-B', noradId: '38771', mission: 'Polar Weather · AHRPT 1701 MHz' },
];

export function durationLabelToMs(label: string): number {
  if (label.startsWith('2 ')) return 2 * HOUR_MS;
  if (label.startsWith('4 ')) return 4 * HOUR_MS;
  if (label.startsWith('24')) return 24 * HOUR_MS;
  if (label.includes('Week')) return 7 * DAY_MS;
  return 24 * HOUR_MS;
}

export function generateInitialTelemetry(): TelemetryPoint[] {
  const now = new Date();
  return Array.from({ length: 20 }, (_, i) => {
    const t = new Date(now.getTime() - (19 - i) * 2000);
    return {
      time: t.toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
      download: Math.floor(110 + Math.random() * 65),
      upload: Math.floor(18 + Math.random() * 14),
      latency: Math.floor(28 + Math.random() * 16),
    };
  });
}

export function decodeWmoWeatherCode(code: number): { label: string; category: 'clear' | 'cloud' | 'rain' | 'storm' } {
  if (code === 0) return { label: 'Clear Sky', category: 'clear' };
  if (code === 1) return { label: 'Mainly Clear', category: 'clear' };
  if (code === 2) return { label: 'Partly Cloudy', category: 'cloud' };
  if (code === 3) return { label: 'Overcast', category: 'cloud' };
  if (code === 45 || code === 48) return { label: 'Fog / Mist', category: 'cloud' };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', category: 'rain' };
  if (code >= 61 && code <= 67) return { label: 'Rain', category: 'rain' };
  if (code >= 71 && code <= 77) return { label: 'Snow Showers', category: 'cloud' };
  if (code >= 80 && code <= 82) return { label: 'Rain Showers', category: 'rain' };
  if (code >= 85 && code <= 86) return { label: 'Snow Squalls', category: 'cloud' };
  if (code >= 95) return { label: 'Thunderstorm', category: 'storm' };
  return { label: 'Variable', category: 'cloud' };
}

export function compassDirection(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}
