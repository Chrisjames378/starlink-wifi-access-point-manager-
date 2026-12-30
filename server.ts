import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as satellite from 'satellite.js';
import { revolutRouter } from './src/server/revolut.js';
import { requireAdmin } from './src/server/admin-auth.js';
import { securityHeaders } from './src/server/security-headers.js';
import { readBearerToken, resolveCustomerSession, signInCustomerWithPassword, refreshCustomerSession, revokeCustomerSession, requestCustomerPasswordRecovery, updateCustomerPassword } from './src/server/customer-auth.js';
import { getOrganizationAccess } from './src/server/org-permissions.js';
import { listOrganizationDevices } from './src/server/org-network.js';
import { listOrganizationSites } from './src/server/org-sites.js';
import { getOrganizationNetworkOverview } from './src/server/org-overview.js';
import { listOrganizationClientTraffic } from './src/server/org-client-traffic.js';
import { getOrganizationDeviceHealth } from './src/server/org-device-health.js';
import { registerOrganizationDevice } from './src/server/register-device.js';
import { loadDeviceSecretKeyring } from './src/server/device-secret-keyring.js';
import { storeOrganizationDeviceSecret } from './src/server/store-device-secret.js';
import { testOrganizationOpenWrtConnection } from './src/server/test-openwrt-connection.js';
import { recordOpenWrtHealthObservation } from './src/server/record-device-health.js';
import { createFixedWindowRateLimiter } from './src/server/fixed-window-rate-limit.js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.use(securityHeaders);
app.use(express.json({ limit: '48kb', verify: (req, _res, buf) => { (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf); } }));
app.use('/api/revolut', revolutRouter);


const customerSignInAttempts = new Map<string, { windowStart: number; count: number }>();

app.post('/api/auth/sign-in', async (req: Request, res: Response) => {
  const now = Date.now();
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  for (const [key, entry] of customerSignInAttempts) {
    if (now - entry.windowStart >= 15 * 60 * 1000) customerSignInAttempts.delete(key);
  }
  if (customerSignInAttempts.size > 10000) customerSignInAttempts.clear();
  const attempt = customerSignInAttempts.get(clientKey);
  if (attempt && now - attempt.windowStart < 15 * 60 * 1000 && attempt.count >= 8) {
    res.setHeader('Retry-After', '900');
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait and try again.' });
    return;
  }
  if (!attempt || now - attempt.windowStart >= 15 * 60 * 1000) {
    customerSignInAttempts.set(clientKey, { windowStart: now, count: 1 });
  } else {
    attempt.count += 1;
  }

  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  try {
    const session = await signInCustomerWithPassword(email, password, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json(session);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'customer_auth_invalid_credentials' || reason === 'customer_auth_invalid_input') {
      res.status(401).json({ error: 'Email or password is incorrect.' });
      return;
    }
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer authentication is not configured.' : 'Sign-in service is temporarily unavailable.',
    });
  }
});

const customerRecoveryAttempts = new Map<string, { windowStart: number; count: number }>();

app.post('/api/auth/recover', async (req: Request, res: Response) => {
  const now = Date.now();
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  for (const [key, entry] of customerRecoveryAttempts) {
    if (now - entry.windowStart >= 15 * 60 * 1000) customerRecoveryAttempts.delete(key);
  }
  if (customerRecoveryAttempts.size > 10000) customerRecoveryAttempts.clear();
  const attempt = customerRecoveryAttempts.get(clientKey);
  if (attempt && now - attempt.windowStart < 15 * 60 * 1000 && attempt.count >= 5) {
    res.setHeader('Retry-After', '900');
    res.status(429).json({ error: 'Please wait before requesting another recovery email.' });
    return;
  }
  if (!attempt || now - attempt.windowStart >= 15 * 60 * 1000) {
    customerRecoveryAttempts.set(clientKey, { windowStart: now, count: 1 });
  } else {
    attempt.count += 1;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  try {
    await requestCustomerPasswordRecovery(email, process.env.CUSTOMER_PASSWORD_RESET_REDIRECT_URL || '', {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(202).json({ message: 'If an account exists for that address, recovery instructions will be sent.' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'customer_auth_invalid_input') {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({ error: status === 503 ? 'Customer recovery is not configured.' : 'Password recovery is temporarily unavailable.' });
  }
});

app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!accessToken) {
    res.status(401).json({ error: 'The password-reset link is invalid or has expired. Request a new one.' });
    return;
  }
  try {
    await updateCustomerPassword(accessToken, newPassword, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(204).end();
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'customer_auth_invalid_password') {
      res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
      return;
    }
    const status = reason === 'customer_auth_invalid_access_token' ? 401 :
      reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({ error: status === 401 ? 'The password-reset link is invalid or has expired. Request a new one.' :
      status === 503 ? 'Customer authentication is not configured.' : 'Password could not be updated. Please try again.' });
  }
});

app.post('/api/auth/refresh', async (req: Request, res: Response) => {
  const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  try {
    const session = await refreshCustomerSession(refreshToken, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json(session);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'customer_auth_invalid_refresh_token') {
      res.status(401).json({ error: 'The customer session has expired. Please sign in again.' });
      return;
    }
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({ error: status === 503 ? 'Customer authentication is not configured.' : 'Session refresh is temporarily unavailable.' });
  }
});

app.post('/api/auth/sign-out', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  try {
    await revokeCustomerSession(accessToken, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_invalid_access_token' ? 401 : reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({ error: status === 401 ? 'The customer session is already invalid.' : status === 503 ? 'Customer authentication is not configured.' : 'Session revocation is temporarily unavailable.' });
  }
});

app.get('/api/auth/session', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid Supabase access token is required.' });
    return;
  }

  try {
    const session = await resolveCustomerSession(accessToken, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    });
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(session);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer authentication is not configured.' : 'Customer identity service is temporarily unavailable.',
    });
  }
});

app.get('/api/org/:organizationId/access', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }

  try {
    const session = await resolveCustomerSession(accessToken, {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    });
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      // Do not disclose whether an inaccessible organization exists.
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(access);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer authentication is not configured.' : 'Customer identity service is temporarily unavailable.',
    });
  }
});

// Minimal security headers for API / SPA responses
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------------- In-Memory Caches ----------------
interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const tleCache = { expiresAt: 0, data: null as null | { satellites: SatelliteRecord[]; updatedAt: string } };
const searchCache = new Map<string, CacheEntry<SatelliteRecord[]>>();
const weatherCache = new Map<string, CacheEntry<unknown>>();
let nzGridCache: CacheEntry<unknown> | null = null;
let radarManifestCache: CacheEntry<{ source: 'rainviewer'; generated: number; frames: Array<{ time: number }> }> | null = null;
const radarPathMap = new Map<string, string>();
const radarTileCache = new Map<string, CacheEntry<Buffer>>();

// Simple per-IP rate limit for AI endpoint (max 20 requests / minute)
const aiRateLimit = new Map<string, { windowStart: number; count: number }>();

interface SatelliteRecord {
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
}

// Allowlisted New Zealand ground stations (default: Pukekohe)
const NZ_STATIONS = [
  { id: 'pukekohe', name: 'Pukekohe', region: 'Franklin / Auckland', lat: -37.2033, lon: 174.9036, altKm: 0.06 },
  { id: 'auckland', name: 'Auckland', region: 'North Island', lat: -36.8485, lon: 174.7633, altKm: 0.03 },
  { id: 'taupo', name: 'Taupō', region: 'Central Plateau', lat: -38.6857, lon: 176.0702, altKm: 0.36 },
  { id: 'wellington', name: 'Wellington', region: 'Lower North Island', lat: -41.2865, lon: 174.7762, altKm: 0.02 },
  { id: 'christchurch', name: 'Christchurch', region: 'Canterbury', lat: -43.5321, lon: 172.6362, altKm: 0.02 },
  { id: 'queenstown', name: 'Queenstown', region: 'Otago', lat: -45.0312, lon: 168.6626, altKm: 0.31 },
  { id: 'dunedin', name: 'Dunedin', region: 'Coastal Otago', lat: -45.8788, lon: 170.5028, altKm: 0.01 },
];

// 12-station grid spanning all of New Zealand for weather forecast overlays
const NZ_GRID_STATIONS = [
  { id: 'kaitaia', name: 'Kaitaia', region: 'Northland', lat: -35.1128, lon: 173.2628, altKm: 0.05 },
  { id: 'auckland', name: 'Auckland', region: 'Auckland', lat: -36.8485, lon: 174.7633, altKm: 0.03 },
  { id: 'tauranga', name: 'Tauranga', region: 'Bay of Plenty', lat: -37.6878, lon: 176.1651, altKm: 0.02 },
  { id: 'new-plymouth', name: 'New Plymouth', region: 'Taranaki', lat: -39.0556, lon: 174.0752, altKm: 0.04 },
  { id: 'gisborne', name: 'Gisborne', region: 'East Cape', lat: -38.6623, lon: 178.0176, altKm: 0.01 },
  { id: 'napier', name: 'Napier', region: "Hawke's Bay", lat: -39.4928, lon: 176.912, altKm: 0.01 },
  { id: 'wellington', name: 'Wellington', region: 'Wellington', lat: -41.2865, lon: 174.7762, altKm: 0.02 },
  { id: 'nelson', name: 'Nelson', region: 'Tasman', lat: -41.2706, lon: 173.284, altKm: 0.02 },
  { id: 'hokitika', name: 'Hokitika', region: 'West Coast', lat: -42.7174, lon: 170.9667, altKm: 0.03 },
  { id: 'christchurch', name: 'Christchurch', region: 'Canterbury', lat: -43.5321, lon: 172.6362, altKm: 0.02 },
  { id: 'queenstown', name: 'Queenstown', region: 'Otago', lat: -45.0312, lon: 168.6626, altKm: 0.31 },
  { id: 'invercargill', name: 'Invercargill', region: 'Southland', lat: -46.4132, lon: 168.3538, altKm: 0.01 },
];

// Core tracked fleet (Starlink + NOAA weather satellites)
const BASE_SATELLITES: Array<{
  id: string;
  noradId: number;
  name: string;
  shortLabel: string;
  designation: string;
  group: 'starlink' | 'noaa';
  mission: string;
  downlink: string;
  nominalFreqMhz: number;
  fallbackTle: [string, string];
  fallbackSource: 'ephemeris';
  fallbackNote: string;
}> = [
  {
    id: 'starlink-423',
    noradId: 101240,
    name: 'Starlink-423 (G15-18)',
    shortLabel: 'G15-18',
    designation: 'Group 15-18 Shell Reference',
    group: 'starlink',
    mission: 'Low-Earth Orbit Broadband',
    downlink: '10.7–12.7 GHz Ku-band',
    nominalFreqMhz: 11700.0,
    fallbackTle: [
      '1 99901U 25180A   26356.50000000  .00002100  00000-0  15000-3 0  9994',
      '2 99901  53.0540 162.4000 0001420  90.1200 269.9800 14.98000000 10019',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Nominal 53.05° shell (~575 km) ephemeris',
  },
  {
    id: 'starlink-1008',
    noradId: 44714,
    name: 'Starlink-1008',
    shortLabel: 'SL-1008',
    designation: 'Starlink v1.0 · Shell 1',
    group: 'starlink',
    mission: 'Low-Earth Orbit Broadband',
    downlink: '10.7–12.7 GHz Ku-band',
    nominalFreqMhz: 11700.0,
    fallbackTle: [
      '1 44714U 19074B   26356.50000000  .00002500  00000-0  16000-3 0  9991',
      '2 44714  53.0542  84.2000 0001380  88.4500 271.6500 15.06391200381234',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'starlink-3219',
    noradId: 49724,
    name: 'Starlink-3219',
    shortLabel: 'SL-3219',
    designation: 'Starlink v1.5 · Shell 4',
    group: 'starlink',
    mission: 'Low-Earth Orbit Broadband',
    downlink: '10.7–12.7 GHz Ku-band',
    nominalFreqMhz: 11700.0,
    fallbackTle: [
      '1 49724U 21115A   26356.50000000  .00002200  00000-0  14500-3 0  9992',
      '2 49724  53.2180 218.5000 0001500  91.2000 268.9000 15.06410000251234',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'noaa-15',
    noradId: 25338,
    name: 'NOAA-15',
    shortLabel: 'NOAA-15',
    designation: 'POES Polar-Orbiting Weather',
    group: 'noaa',
    mission: 'APT Weather Imagery (137.62 MHz)',
    downlink: '137.620 MHz APT · 1702.5 MHz HRPT',
    nominalFreqMhz: 137.62,
    fallbackTle: [
      '1 25338U 98030A   26356.50000000  .00000180  00000-0  92000-4 0  9996',
      '2 25338  98.5400 312.8000 0011200 124.2000 236.1000 14.26020000432101',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'noaa-18',
    noradId: 28654,
    name: 'NOAA-18',
    shortLabel: 'NOAA-18',
    designation: 'POES Polar-Orbiting Weather',
    group: 'noaa',
    mission: 'APT Weather Imagery (137.9125 MHz)',
    downlink: '137.9125 MHz APT · 1707 MHz HRPT',
    nominalFreqMhz: 137.9125,
    fallbackTle: [
      '1 28654U 05018A   26356.50000000  .00000160  00000-0  96000-4 0  9993',
      '2 28654  98.9600  18.4000 0014500 212.1000 148.0000 14.13250000112233',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'noaa-19',
    noradId: 33591,
    name: 'NOAA-19',
    shortLabel: 'NOAA-19',
    designation: 'POES Polar-Orbiting Weather',
    group: 'noaa',
    mission: 'APT Weather Imagery / Sounding',
    downlink: '137.100 MHz APT · 1698 MHz HRPT',
    nominalFreqMhz: 137.1,
    fallbackTle: [
      '1 33591U 09005A   26356.50000000  .00000150  00000-0  10500-3 0  9995',
      '2 33591  99.1800  42.1000 0014200 180.5000 179.6000 14.12450000912345',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'noaa-20',
    noradId: 43013,
    name: 'NOAA-20',
    shortLabel: 'NOAA-20',
    designation: 'JPSS-1 Sun-Synchronous Weather',
    group: 'noaa',
    mission: 'VIIRS Imagery / CrIS Atmospheric',
    downlink: '7812.0 MHz X-band Direct Broadcast',
    nominalFreqMhz: 7812.0,
    fallbackTle: [
      '1 43013U 17073A   26356.50000000  .00000120  00000-0  65000-4 0  9998',
      '2 43013  98.7420 296.4000 0001600  78.4000 281.7000 14.19560000462345',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
  {
    id: 'noaa-21',
    noradId: 54234,
    name: 'NOAA-21',
    shortLabel: 'NOAA-21',
    designation: 'JPSS-2 Sun-Synchronous Weather',
    group: 'noaa',
    mission: 'VIIRS Imagery / ATMS Microwave',
    downlink: '7812.0 MHz X-band Direct Broadcast',
    nominalFreqMhz: 7812.0,
    fallbackTle: [
      '1 54234U 22150A   26356.50000000  .00000110  00000-0  62000-4 0  9990',
      '2 54234  98.7440 245.1000 0001500  82.1000 278.0000 14.19550000212345',
    ],
    fallbackSource: 'ephemeris',
    fallbackNote: 'Cached orbital fallback',
  },
];

function parseTleBlocks(rawText: string): Array<{ name: string; noradId: number; line1: string; line2: string }> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const results: Array<{ name: string; noradId: number; line1: string; line2: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('1 ') && i + 1 < lines.length && lines[i + 1].startsWith('2 ')) {
      const line1 = lines[i];
      const line2 = lines[i + 1];
      const name = i > 0 && !lines[i - 1].startsWith('1 ') && !lines[i - 1].startsWith('2 ') ? lines[i - 1] : `NORAD ${line1.slice(2, 7).trim()}`;
      const noradId = Number(line1.slice(2, 7).trim());
      if (Number.isFinite(noradId) && line1.length >= 60 && line2.length >= 60) {
        results.push({ name, noradId, line1, line2 });
      }
      i += 1;
    }
  }
  return results;
}

async function fetchCelestrakByCatnr(noradId: number): Promise<{ name: string; line1: string; line2: string } | null> {
  if (noradId >= 99000) return null; // Synthetic reference shell
  const url = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${encodeURIComponent(String(noradId))}&FORMAT=tle`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SkyLinkCommand/2.0 (orbital-telemetry)' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;
  const text = await res.text();
  if (/no gp data found/i.test(text) || /not allowed/i.test(text)) return null;
  const parsed = parseTleBlocks(text);
  return parsed[0] || null;
}

function estimateLinkImpact(precipMm: number, cloudPct: number) {
  const rainComp = precipMm > 0 ? Math.min(9.5, 0.75 * Math.pow(precipMm, 0.88)) : 0;
  const cloudComp = (cloudPct / 100) * 0.45;
  const fadeDb = Number((0.15 + rainComp + cloudComp).toFixed(2));
  const risk: 'Nominal' | 'Moderate' | 'Elevated' =
    fadeDb >= 2.0 ? 'Elevated' : fadeDb >= 1.1 ? 'Moderate' : 'Nominal';
  const note =
    risk === 'Elevated'
      ? 'Significant Ku-band rain fade; prioritize VoWiFi & SQM.'
      : risk === 'Moderate'
        ? 'Light atmospheric attenuation across NZ dish elevation.'
        : 'Clear RF path with minimal Ku/Ka-band attenuation.';
  return { fadeDb, risk, note };
}

// ---------------- Satellite TLE Endpoints ----------------

app.get('/api/org/:organizationId/network/sites', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }

  try {
    const config = {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:read')) {
      res.status(403).json({ error: 'Network read permission is required.' });
      return;
    }
    const sites = await listOrganizationSites(session, req.params.organizationId, config);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ organizationId: req.params.organizationId, sites, source: 'supabase' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503
      : reason === 'organization_network_read_denied' ? 403
      : reason === 'invalid_supabase_url' ? 503
      : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer network data is not configured.'
        : status === 403 ? 'Network read permission is required.'
        : 'Unable to load organization sites.',
    });
  }
});

app.get('/api/org/:organizationId/network/devices', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }

  try {
    const config = {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:read')) {
      res.status(403).json({ error: 'Network read permission is required.' });
      return;
    }
    const devices = await listOrganizationDevices(session, req.params.organizationId, config);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ organizationId: req.params.organizationId, devices, source: 'supabase' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503
      : reason === 'organization_network_read_denied' ? 403
      : reason === 'invalid_supabase_url' ? 503
      : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer network data is not configured.'
        : status === 403 ? 'Network read permission is required.'
        : 'Customer network data is temporarily unavailable.',
    });
  }
});

app.get('/api/org/:organizationId/network/overview', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }

  try {
    const config = {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:read')) {
      res.status(403).json({ error: 'Network read permission is required.' });
      return;
    }
    const overview = await getOrganizationNetworkOverview(session, req.params.organizationId, config);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ organizationId: req.params.organizationId, ...overview, source: 'supabase' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' || reason === 'invalid_supabase_url' ? 503
      : reason === 'organization_network_read_denied' ? 403
      : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer network data is not configured.'
        : status === 403 ? 'Network read permission is required.'
        : 'Customer network overview is temporarily unavailable.',
    });
  }
});

app.post('/api/org/:organizationId/network/devices', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  const requestId = req.get('idempotency-key') || '';
  const config = {
    supabaseUrl: process.env.SUPABASE_URL || '',
    publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  };
  try {
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const result = await registerOrganizationDevice(session, {
      organizationId: req.params.organizationId,
      siteId: body.siteId,
      vendor: body.vendor,
      displayName: body.displayName,
      model: body.model,
    }, requestId, config);
    if (result.ok === false) {
      const status = result.reason === 'permission_denied' ? 403
        : result.reason === 'invalid_input' ? 400
        : result.reason === 'idempotency_conflict' ? 409
        : result.reason === 'not_configured' ? 503 : 502;
      res.status(status).json({ error: status === 403 ? 'Network management permission is required.'
        : status === 400 ? 'The device registration details or Idempotency-Key are invalid.'
        : status === 409 ? 'This Idempotency-Key was already used with different device details.'
        : status === 503 ? 'Device registration is not configured.'
        : 'Device registration is temporarily unavailable.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.created ? 201 : 200).json({ deviceId: result.deviceId, created: result.created, managementMode: 'read_only', connectionState: 'unconfigured' });
  } catch {
    res.status(502).json({ error: 'Device registration is temporarily unavailable.' });
  }
});
const openWrtProbeLimiter = createFixedWindowRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 3,
  maxKeys: 10_000,
});

app.post('/api/org/:organizationId/network/devices/:deviceId/connection-test', async (req: Request, res: Response) => {
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  const rateKey = [clientKey, req.params.organizationId, req.params.deviceId].join(':');
  const attempt = openWrtProbeLimiter.check(rateKey);
  if (!attempt.allowed) {
    res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
    res.status(429).json({ error: 'Too many router connection tests. Please wait and try again.' });
    return;
  }

  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  const config = {
    supabaseUrl: process.env.SUPABASE_URL || '',
    publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  };
  try {
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:manage')) {
      res.status(403).json({ error: 'Network management permission is required.' });
      return;
    }
    let keyring;
    try { keyring = loadDeviceSecretKeyring(); } catch {
      res.status(503).json({ error: 'The device credential vault is not configured.' });
      return;
    }
    const allowedHosts = (process.env.OPENWRT_ALLOWED_HOSTS || '')
      .split(',').map((host) => host.trim()).filter(Boolean);
    if (allowedHosts.length === 0) {
      res.status(503).json({ error: 'OpenWrt connection testing is not enabled for an approved host.' });
      return;
    }
    const result = await testOrganizationOpenWrtConnection(
      session, req.params.organizationId, req.params.deviceId, keyring, config, allowedHosts,
    );
    if (result.ok === false) {
      const status = result.reason === 'permission_denied' ? 403
        : result.reason === 'invalid_input' ? 400
        : result.reason === 'not_configured' || result.reason === 'host_not_allowed' ? 503
        : result.reason === 'device_not_found' ? 404
        : result.reason === 'device_not_ready' || result.reason === 'credential_unavailable' ? 409 : 502;
      res.status(status).json({
        error: status === 403 ? 'Network management permission is required.'
          : status === 400 ? 'The device reference is invalid.'
          : status === 503 ? 'OpenWrt connection testing is not enabled for this device.'
          : status === 404 ? 'The device was not found in this organization.'
          : status === 409 ? 'The device needs valid OpenWrt credentials before it can be tested.'
          : 'The read-only router connection test failed.',
      });
      return;
    }
    const historyRecorded = result.ok
      ? await recordOpenWrtHealthObservation(req.params.organizationId, req.params.deviceId, result, config)
      : false;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json({ ...result, historyRecorded });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer authentication is not configured.' : 'The read-only router connection test failed.',
    });
  }
});

const deviceCredentialAttempts = new Map<string, { windowStart: number; count: number }>();

app.post('/api/org/:organizationId/network/devices/:deviceId/credentials', async (req: Request, res: Response) => {
  const now = Date.now();
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  for (const [key, entry] of deviceCredentialAttempts) {
    if (now - entry.windowStart >= 15 * 60 * 1000) deviceCredentialAttempts.delete(key);
  }
  if (deviceCredentialAttempts.size > 10000) deviceCredentialAttempts.clear();
  const attempt = deviceCredentialAttempts.get(clientKey);
  if (attempt && now - attempt.windowStart < 15 * 60 * 1000 && attempt.count >= 5) {
    res.setHeader('Retry-After', '900');
    res.status(429).json({ error: 'Too many credential setup attempts. Please wait and try again.' });
    return;
  }
  if (!attempt || now - attempt.windowStart >= 15 * 60 * 1000) {
    deviceCredentialAttempts.set(clientKey, { windowStart: now, count: 1 });
  } else {
    attempt.count += 1;
  }

  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  const config = {
    supabaseUrl: process.env.SUPABASE_URL || '',
    publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  };
  try {
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:manage')) {
      res.status(403).json({ error: 'Network management permission is required.' });
      return;
    }
    let keyring;
    try { keyring = loadDeviceSecretKeyring(); } catch {
      res.status(503).json({ error: 'The device credential vault is not configured.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const result = await storeOrganizationDeviceSecret(
      session, req.params.organizationId, req.params.deviceId,
      { baseUrl: body.baseUrl, username: body.username, password: body.password },
      keyring, config,
    );
    if (result.ok === false) {
      const status = result.reason === 'permission_denied' ? 403
        : result.reason === 'invalid_input' ? 400
        : result.reason === 'not_configured' ? 503
        : result.reason === 'device_not_found' ? 404 : 502;
      res.status(status).json({
        error: status === 403 ? 'Network management permission is required.'
          : status === 400 ? 'Enter a valid HTTPS OpenWrt endpoint and router credentials.'
          : status === 503 ? 'The device credential vault is not configured.'
          : status === 404 ? 'The OpenWrt device was not found in this organization.'
          : 'Device credentials could not be stored. Please try again.',
      });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(result.rotated ? 200 : 201).json({
      credentialRef: result.credentialRef,
      rotated: result.rotated,
      connectionState: 'unconfigured',
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' ? 503 : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer authentication is not configured.' : 'Device credentials could not be stored. Please try again.',
    });
  }
});

app.get('/api/org/:organizationId/network/traffic', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  try {
    const config = {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:read')) {
      res.status(403).json({ error: 'Network read permission is required.' });
      return;
    }
    const since = typeof req.query.since === 'string' ? req.query.since : undefined;
    const traffic = await listOrganizationClientTraffic(session, req.params.organizationId, config, { since });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ organizationId: req.params.organizationId, window: { since: since ?? new Date(Date.now() - 86400000).toISOString() }, traffic, source: 'supabase' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' || reason === 'invalid_supabase_url' ? 503
      : reason === 'organization_network_read_denied' ? 403
      : reason === 'invalid_traffic_window' || reason === 'invalid_organization_id' ? 400
      : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer network data is not configured.'
        : status === 403 ? 'Network read permission is required.'
        : status === 400 ? 'The requested traffic time window is invalid.'
        : 'Client traffic analytics are temporarily unavailable.',
    });
  }
});

app.get('/api/org/:organizationId/network/health-history', async (req: Request, res: Response) => {
  const accessToken = readBearerToken(req.get('authorization'));
  if (!accessToken) {
    res.status(401).json({ error: 'A valid customer session is required.' });
    return;
  }
  try {
    const config = {
      supabaseUrl: process.env.SUPABASE_URL || '',
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    };
    const session = await resolveCustomerSession(accessToken, config);
    if (!session) {
      res.status(401).json({ error: 'The customer session is invalid or expired.' });
      return;
    }
    const access = getOrganizationAccess(session, req.params.organizationId);
    if (!access) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    if (!access.capabilities.includes('network:read')) {
      res.status(403).json({ error: 'Network read permission is required.' });
      return;
    }
    const since = typeof req.query.since === 'string' ? req.query.since : undefined;
    const report = await getOrganizationDeviceHealth(session, req.params.organizationId, config, { since });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json({ organizationId: req.params.organizationId, ...report, source: 'supabase' });
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status = reason === 'customer_auth_not_configured' || reason === 'invalid_supabase_url' ? 503
      : reason === 'organization_network_read_denied' ? 403
      : reason === 'invalid_health_window' || reason === 'invalid_organization_id' ? 400
      : 502;
    res.status(status).json({
      error: status === 503 ? 'Customer network data is not configured.'
        : status === 403 ? 'Network read permission is required.'
        : status === 400 ? 'The requested health-history window is invalid.'
        : 'Device health history is temporarily unavailable.',
    });
  }
});

app.get('/api/satellites/tle', async (req: Request, res: Response) => {
  try {
    const force = req.query.refresh === '1';
    if (!force && tleCache.data && Date.now() < tleCache.expiresAt) {
      res.json(tleCache.data);
      return;
    }

    const nowIso = new Date().toISOString();
    const satellites: SatelliteRecord[] = await Promise.all(
      BASE_SATELLITES.map(async (spec) => {
        try {
          const live = await fetchCelestrakByCatnr(spec.noradId);
          if (live) {
            return {
              id: spec.id,
              noradId: spec.noradId,
              name: spec.name,
              shortLabel: spec.shortLabel,
              designation: spec.designation,
              group: spec.group,
              mission: spec.mission,
              downlink: spec.downlink,
              nominalFreqMhz: spec.nominalFreqMhz,
              line1: live.line1,
              line2: live.line2,
              source: 'celestrak' as const,
              sourceNote: 'Live CelesTrak GP element set',
              fetchedAt: nowIso,
            };
          }
        } catch {
          // Fall through cleanly to labeled ephemeris fallback
        }
        return {
          id: spec.id,
          noradId: spec.noradId,
          name: spec.name,
          shortLabel: spec.shortLabel,
          designation: spec.designation,
          group: spec.group,
          mission: spec.mission,
          downlink: spec.downlink,
          nominalFreqMhz: spec.nominalFreqMhz,
          line1: spec.fallbackTle[0],
          line2: spec.fallbackTle[1],
          source: spec.fallbackSource,
          sourceNote: spec.fallbackNote,
          fetchedAt: nowIso,
        };
      })
    );

    const payload = { satellites, updatedAt: nowIso };
    tleCache.data = payload;
    tleCache.expiresAt = Date.now() + 2 * 60 * 60 * 1000;
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to fetch satellite ephemeris.' });
  }
});

app.get('/api/satellites/search', async (req: Request, res: Response) => {
  const raw = String(req.query.q || '').trim();
  const isNumeric = /^\d{1,6}$/.test(raw);
  const isName = /^[A-Za-z0-9\- ]{2,28}$/.test(raw);
  if (!isNumeric && !isName) {
    res.status(400).json({ error: 'Provide a valid NORAD ID (digits) or satellite name (2–28 chars).' });
    return;
  }

  const cacheKey = raw.toUpperCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.json({ results: cached.data });
    return;
  }

  try {
    const queryParam = isNumeric ? `CATNR=${encodeURIComponent(raw)}` : `NAME=${encodeURIComponent(raw)}`;
    const url = `https://celestrak.org/NORAD/elements/gp.php?${queryParam}&FORMAT=tle`;
    const upstream = await fetch(url, {
      headers: { 'User-Agent': 'SkyLinkCommand/2.0 (orbital-search)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      res.status(502).json({ error: 'CelesTrak lookup failed.' });
      return;
    }
    const text = await upstream.text();
    const blocks = parseTleBlocks(text).slice(0, 12);
    const nowIso = new Date().toISOString();

    const results: SatelliteRecord[] = blocks.map((b) => {
      const upper = b.name.toUpperCase();
      const group: 'starlink' | 'noaa' | 'custom' = upper.includes('STARLINK')
        ? 'starlink'
        : upper.includes('NOAA') || upper.includes('METEOR') || upper.includes('METOP') || upper.includes('HIMAWARI')
          ? 'noaa'
          : 'custom';
      return {
        id: `custom-${b.noradId}`,
        noradId: b.noradId,
        name: b.name,
        shortLabel: b.name.replace(/\s*\(.*?\)\s*/g, '').slice(0, 10),
        designation: `NORAD ${b.noradId} · CelesTrak Search`,
        group,
        mission: group === 'starlink' ? 'LEO Broadband' : group === 'noaa' ? 'Weather / Earth Observation' : 'Tracked Orbital Object',
        downlink: upper.includes('ISS')
          ? '145.800 MHz APRS / SSTV'
          : upper.includes('METEOR')
            ? '137.900 MHz LRPT'
            : group === 'starlink'
              ? '10.7–12.7 GHz Ku-band'
              : '137.500 MHz VHF Telemetry',
        line1: b.line1,
        line2: b.line2,
        source: 'celestrak',
        sourceNote: 'Live CelesTrak GP element set',
        fetchedAt: nowIso,
      };
    });

    searchCache.set(cacheKey, { data: results, expiresAt: Date.now() + 30 * 60 * 1000 });
    res.json({ results });
  } catch {
    res.status(502).json({ error: 'Satellite search is temporarily unavailable.' });
  }
});

// ---------------- Open-Meteo NZ Weather Endpoints ----------------
app.get('/api/weather/nz', async (req: Request, res: Response) => {
  const stationParam = String(req.query.station || 'pukekohe').toLowerCase();
  const station = NZ_STATIONS.find((s) => s.id === stationParam) || NZ_STATIONS[0];
  const force = req.query.refresh === '1';

  const cached = weatherCache.get(station.id);
  if (!force && cached && Date.now() < cached.expiresAt) {
    res.json(cached.data);
    return;
  }

  try {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(station.lat));
    url.searchParams.set('longitude', String(station.lon));
    url.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
    );
    url.searchParams.set(
      'hourly',
      'temperature_2m,precipitation_probability,precipitation,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,weather_code'
    );
    url.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max'
    );
    url.searchParams.set('timezone', 'Pacific/Auckland');
    url.searchParams.set('forecast_days', '7');

    const upstream = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      res.status(502).json({ error: 'Open-Meteo weather request failed.' });
      return;
    }
    const raw = (await upstream.json()) as {
      current: {
        time: string;
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        precipitation: number;
        weather_code: number;
        cloud_cover: number;
        surface_pressure: number;
        wind_speed_10m: number;
        wind_direction_10m: number;
        wind_gusts_10m: number;
      };
      hourly: {
        time: string[];
        temperature_2m: number[];
        precipitation_probability: number[];
        precipitation: number[];
        cloud_cover: number[];
        surface_pressure: number[];
        wind_speed_10m: number[];
        wind_direction_10m: number[];
        weather_code: number[];
      };
      daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_sum: number[];
        precipitation_probability_max: number[];
        wind_speed_10m_max: number[];
      };
    };

    const curIsoHour = raw.current.time.slice(0, 13);
    const startIdx = Math.max(0, raw.hourly.time.findIndex((t) => t.startsWith(curIsoHour)));

    const payload = {
      station,
      source: 'open-meteo' as const,
      updatedAt: new Date().toISOString(),
      current: {
        observedAt: raw.current.time,
        tempC: raw.current.temperature_2m,
        feelsLikeC: raw.current.apparent_temperature,
        humidityPct: raw.current.relative_humidity_2m,
        precipMm: raw.current.precipitation,
        weatherCode: raw.current.weather_code,
        cloudPct: raw.current.cloud_cover,
        pressureHpa: raw.current.surface_pressure,
        windKmh: raw.current.wind_speed_10m,
        windDirDeg: raw.current.wind_direction_10m,
        windGustKmh: raw.current.wind_gusts_10m,
      },
      linkImpact: estimateLinkImpact(raw.current.precipitation, raw.current.cloud_cover),
      hourly24: raw.hourly.time.slice(startIdx, startIdx + 24).map((iso, offset) => {
        const i = startIdx + offset;
        return {
          time: iso.slice(11, 16),
          isoTime: iso,
          tempC: raw.hourly.temperature_2m[i],
          rainProb: raw.hourly.precipitation_probability[i],
          precipMm: raw.hourly.precipitation[i],
          cloudPct: raw.hourly.cloud_cover[i],
          pressureHpa: raw.hourly.surface_pressure[i],
          windKmh: raw.hourly.wind_speed_10m[i],
          windDirDeg: raw.hourly.wind_direction_10m[i],
          weatherCode: raw.hourly.weather_code[i],
        };
      }),
      daily7: raw.daily.time.map((date, i) => ({
        date,
        weatherCode: raw.daily.weather_code[i],
        tempMaxC: raw.daily.temperature_2m_max[i],
        tempMinC: raw.daily.temperature_2m_min[i],
        precipSumMm: raw.daily.precipitation_sum[i],
        rainProbMax: raw.daily.precipitation_probability_max[i],
        windMaxKmh: raw.daily.wind_speed_10m_max[i],
      })),
    };

    weatherCache.set(station.id, { data: payload, expiresAt: Date.now() + 10 * 60 * 1000 });
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to fetch Open-Meteo station forecast.' });
  }
});

app.get('/api/weather/nz-grid', async (req: Request, res: Response) => {
  const force = req.query.refresh === '1';
  if (!force && nzGridCache && Date.now() < nzGridCache.expiresAt) {
    res.json(nzGridCache.data);
    return;
  }

  try {
    const lats = NZ_GRID_STATIONS.map((s) => s.lat).join(',');
    const lons = NZ_GRID_STATIONS.map((s) => s.lon).join(',');
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', lats);
    url.searchParams.set('longitude', lons);
    url.searchParams.set(
      'current',
      'temperature_2m,precipitation,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,weather_code'
    );
    url.searchParams.set(
      'hourly',
      'temperature_2m,precipitation_probability,precipitation,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,weather_code'
    );
    url.searchParams.set('timezone', 'Pacific/Auckland');
    url.searchParams.set('forecast_days', '2');

    const upstream = await fetch(url.toString(), { signal: AbortSignal.timeout(9000) });
    if (!upstream.ok) {
      res.status(502).json({ error: 'Open-Meteo grid request failed.' });
      return;
    }

    const raw = (await upstream.json()) as Array<{
      current: { time: string };
      hourly: {
        time: string[];
        temperature_2m: number[];
        precipitation_probability: number[];
        precipitation: number[];
        cloud_cover: number[];
        surface_pressure: number[];
        wind_speed_10m: number[];
        wind_direction_10m: number[];
        weather_code: number[];
      };
    }>;

    const list = Array.isArray(raw) ? raw : [raw];
    const first = list[0];
    const obsHour = first.current.time.slice(0, 13);
    const startIdx = Math.max(0, first.hourly.time.findIndex((t) => t.startsWith(obsHour)));
    const hours = first.hourly.time.slice(startIdx, startIdx + 24).map((t) => t.slice(11, 16));

    const payload = {
      source: 'open-meteo' as const,
      updatedAt: new Date().toISOString(),
      observedAt: first.current.time,
      hours,
      stations: NZ_GRID_STATIONS.map((st, idx) => {
        const entry = list[idx] || first;
        return {
          ...st,
          frames: entry.hourly.time.slice(startIdx, startIdx + 24).map((iso, off) => {
            const i = startIdx + off;
            return {
              time: iso.slice(11, 16),
              tempC: entry.hourly.temperature_2m[i],
              precipMm: entry.hourly.precipitation[i],
              rainProb: entry.hourly.precipitation_probability[i],
              cloudPct: entry.hourly.cloud_cover[i],
              pressureHpa: entry.hourly.surface_pressure[i],
              windKmh: entry.hourly.wind_speed_10m[i],
              windDirDeg: entry.hourly.wind_direction_10m[i],
              weatherCode: entry.hourly.weather_code[i],
            };
          }),
        };
      }),
    };

    nzGridCache = { data: payload, expiresAt: Date.now() + 10 * 60 * 1000 };
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to fetch NZ weather grid.' });
  }
});

// ---------------- RainViewer Radar Proxy ----------------
app.get('/api/radar/latest', async (_req: Request, res: Response) => {
  try {
    if (radarManifestCache && Date.now() < radarManifestCache.expiresAt) {
      res.json(radarManifestCache.data);
      return;
    }

    const upstream = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
      signal: AbortSignal.timeout(7000),
    });
    if (!upstream.ok) {
      res.status(502).json({ error: 'RainViewer manifest unavailable.' });
      return;
    }

    const raw = (await upstream.json()) as {
      generated?: number;
      radar?: { past?: Array<{ time: number; path: string }>; nowcast?: Array<{ time: number; path: string }> };
    };
    const combined = [...(raw.radar?.past || []), ...(raw.radar?.nowcast || [])];
    const frames: Array<{ time: number }> = [];
    for (const item of combined) {
      if (
        item &&
        typeof item.time === 'number' &&
        Number.isFinite(item.time) &&
        typeof item.path === 'string' &&
        /^\/v2\/radar\/[a-f0-9]+$/.test(item.path)
      ) {
        radarPathMap.set(String(item.time), item.path);
        frames.push({ time: item.time });
      }
    }

    const payload = {
      source: 'rainviewer' as const,
      generated: raw.generated || Math.floor(Date.now() / 1000),
      frames,
    };
    radarManifestCache = { data: payload, expiresAt: Date.now() + 5 * 60 * 1000 };
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to reach RainViewer radar service.' });
  }
});

app.get('/api/radar/tile/:time/:z/:x/:y', async (req: Request, res: Response) => {
  const { time, z, x, y } = req.params;
  if (!/^\d{9,11}$/.test(time) || !/^\d$/.test(z) || !/^\d{1,3}$/.test(x) || !/^\d{1,3}$/.test(y)) {
    res.status(400).send('Invalid tile parameters');
    return;
  }

  const zi = Number(z);
  const xi = Number(x);
  const yi = Number(y);
  const maxTile = Math.pow(2, zi);
  if (zi < 0 || zi > 7 || xi < 0 || xi >= maxTile || yi < 0 || yi >= maxTile) {
    res.status(400).send('Tile coordinate out of bounds');
    return;
  }

  const basePath = radarPathMap.get(time);
  if (!basePath) {
    res.status(404).send('Radar frame expired');
    return;
  }

  const cacheKey = `${time}-${zi}-${xi}-${yi}`;
  const cached = radarTileCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(cached.data);
    return;
  }

  try {
    const tileUrl = `https://tilecache.rainviewer.com${basePath}/256/${zi}/${xi}/${yi}/6/1_1.png`;
    const upstream = await fetch(tileUrl, { signal: AbortSignal.timeout(7000) });
    if (!upstream.ok) {
      res.status(502).send('Radar tile fetch failed');
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    radarTileCache.set(cacheKey, { data: buf, expiresAt: Date.now() + 10 * 60 * 1000 });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  } catch {
    res.status(502).send('Radar proxy error');
  }
});

// ---------------- NOAA SWPC Space Weather (Live Kp-index) ----------------
interface SpaceWeatherCacheData {
  source: 'noaa-swpc';
  observedAt: string;
  kpIndex: number;
  stormLevel: 'G0 Quiet' | 'G1 Minor' | 'G2 Moderate' | 'G3 Strong' | 'G4 Severe' | 'G5 Extreme';
  alertActive: boolean;
  recent: Array<{ time: string; kp: number }>;
}
let spaceWeatherCache: CacheEntry<SpaceWeatherCacheData> | null = null;

function kpToStormLevel(kp: number): SpaceWeatherCacheData['stormLevel'] {
  if (kp >= 9) return 'G5 Extreme';
  if (kp >= 8) return 'G4 Severe';
  if (kp >= 7) return 'G3 Strong';
  if (kp >= 6) return 'G2 Moderate';
  if (kp >= 5) return 'G1 Minor';
  return 'G0 Quiet';
}

async function fetchNoaaSwpcKp(): Promise<SpaceWeatherCacheData | null> {
  if (spaceWeatherCache && Date.now() < spaceWeatherCache.expiresAt) {
    return spaceWeatherCache.data;
  }
  try {
    const upstream = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json', {
      headers: { 'User-Agent': 'SkyLinkCommand/2.0 (space-weather)' },
      signal: AbortSignal.timeout(7000),
    });
    if (!upstream.ok) return null;
    const rows = (await upstream.json()) as Array<
      string[] | { time_tag?: string; Kp?: number | string; kp?: number | string }
    >;
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const dataRows = rows
      .map((r) => {
        if (Array.isArray(r)) {
          return { time: String(r[0] || ''), kp: Number(r[1]) };
        }
        return {
          time: String(r.time_tag || ''),
          kp: Number(r.Kp ?? r.kp),
        };
      })
      .filter((r) => r.time && r.time !== 'time_tag' && Number.isFinite(r.kp));
    if (dataRows.length === 0) return null;

    const latest = dataRows[dataRows.length - 1];
    const payload: SpaceWeatherCacheData = {
      source: 'noaa-swpc',
      observedAt: latest.time,
      kpIndex: Number(latest.kp.toFixed(2)),
      stormLevel: kpToStormLevel(latest.kp),
      alertActive: latest.kp >= 5,
      recent: dataRows.slice(-8).map((r) => ({
        time: r.time.slice(11, 16) || r.time.slice(-5),
        kp: Number(r.kp.toFixed(2)),
      })),
    };
    spaceWeatherCache = { data: payload, expiresAt: Date.now() + 15 * 60 * 1000 };
    return payload;
  } catch {
    return null;
  }
}

app.get('/api/space-weather/kp', async (_req: Request, res: Response) => {
  const data = await fetchNoaaSwpcKp();
  if (!data) {
    res.status(502).json({ error: 'NOAA SWPC Kp-index daemon is temporarily unreachable.' });
    return;
  }
  res.json(data);
});

// ---------------- Dispatch, PayPal & Sub-Bot Status ----------------
function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0 && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function parseAdminPhoneList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const cleaned = part.replace(/[\s\-().]/g, '');
    if (!cleaned) continue;
    let norm = cleaned;
    if (cleaned.startsWith('00')) norm = `+${cleaned.slice(2)}`;
    else if (/^0[2-9]\d{6,10}$/.test(cleaned)) norm = `+64${cleaned.slice(1)}`;
    else if (/^64\d{7,10}$/.test(cleaned)) norm = `+${cleaned}`;
    if (/^\+[1-9]\d{6,14}$/.test(norm) && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out.slice(0, 10);
}

function maskPhone(phone: string): string {
  if (phone.length < 7) return '***';
  return `${phone.slice(0, 5)}•••${phone.slice(-3)}`;
}

function getDispatchConfig() {
  const smsWebhookUrl = (process.env.SMS_WEBHOOK_URL || '').trim();
  const smsWebhookToken = (process.env.SMS_WEBHOOK_TOKEN || '').trim();
  const adminAlertPhones = parseAdminPhoneList(process.env.ADMIN_ALERT_PHONES || '');
  const oppoDeviceLabel = (process.env.OPPO_DEVICE_LABEL || 'Oppo A6X').trim().slice(0, 40) || 'Oppo A6X';
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || '').trim();
  return {
    smsRelayConfigured: isValidHttpsUrl(smsWebhookUrl),
    smsWebhookUrl,
    smsWebhookToken,
    adminAlertPhones,
    oppoDeviceLabel,
    emailRelayConfigured: resendApiKey.length > 8 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(emailFrom),
    resendApiKey,
    emailFrom,
  };
}

function getPayPalConfig() {
  const envRaw = (process.env.PAYPAL_ENV || 'sandbox').trim().toLowerCase();
  const mode: 'sandbox' | 'live' = envRaw === 'live' ? 'live' : 'sandbox';
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
  const webhookId = (process.env.PAYPAL_WEBHOOK_ID || '').trim();
  const baseUrl = mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const planWeeklyStarter = (process.env.PAYPAL_PLAN_WEEKLY_STARTER || '').trim();
  const planWeekly = (process.env.PAYPAL_PLAN_WEEKLY || '').trim();
  const planSolo = (process.env.PAYPAL_PLAN_MONTHLY_SOLO || '').trim();
  const planCamper = (process.env.PAYPAL_PLAN_MONTHLY_CAMPER || '').trim();
  const planFamily = (process.env.PAYPAL_PLAN_MONTHLY_FAMILY || '').trim();

  const plans = [
    {
      id: 'weekly-starter',
      name: 'Weekly Starter',
      billingCycle: 'week' as const,
      priceNzd: 8,
      description: 'Light browsing, email & VoWiFi · 1 device',
      paypalPlanId: planWeeklyStarter,
      paypalPlanIdConfigured: Boolean(planWeeklyStarter),
    },
    {
      id: 'weekly-unlimited',
      name: 'Weekly Unlimited',
      billingCycle: 'week' as const,
      priceNzd: 12,
      description: 'Auto-renewing 7-day Starlink Wi-Fi pass · 1–2 devices',
      paypalPlanId: planWeekly,
      paypalPlanIdConfigured: Boolean(planWeekly),
    },
    {
      id: 'monthly-solo',
      name: 'Monthly Solo',
      billingCycle: 'month' as const,
      priceNzd: 25,
      description: 'Budget 30-day remote work & VoWiFi plan · 2 devices',
      paypalPlanId: planSolo,
      paypalPlanIdConfigured: Boolean(planSolo),
    },
    {
      id: 'monthly-camper',
      name: 'Monthly Camper',
      billingCycle: 'month' as const,
      priceNzd: 39,
      description: 'Auto-renewing 30-day campground & motorhome plan · 4 devices',
      paypalPlanId: planCamper,
      paypalPlanIdConfigured: Boolean(planCamper),
    },
    {
      id: 'monthly-family',
      name: 'Monthly Family & Pro',
      billingCycle: 'month' as const,
      priceNzd: 59,
      description: 'Priority QoS & VoWiFi monthly plan · up to 8 devices',
      paypalPlanId: planFamily,
      paypalPlanIdConfigured: Boolean(planFamily),
    },
  ];

  return {
    configured: clientId.length > 10 && clientSecret.length > 10,
    mode,
    baseUrl,
    clientId,
    clientSecret,
    webhookId,
    webhookConfigured: webhookId.length > 5,
    plans,
  };
}

function getBotChannels() {
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const telegramChat = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim() || '';
  const validDiscord = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_\-]+$/.test(discordUrl);
  const dispatch = getDispatchConfig();
  const paypal = getPayPalConfig();
  return {
    captivePortal: true,
    telegram: Boolean(telegramToken.length > 12 && telegramChat.length > 0),
    discord: validDiscord,
    smsRelay: dispatch.smsRelayConfigured,
    emailRelay: dispatch.emailRelayConfigured,
    paypalLive: paypal.configured,
  };
}

app.get('/api/bots/status', (_req: Request, res: Response) => {
  const channels = getBotChannels();
  res.json({
    bots: [
      {
        tool: 'manage_hotspot_access',
        name: 'Hotspot Concierge & Billing',
        role: 'Balance, voucher/PayPal checks, MAC unlock/revoke',
        status: 'ready',
        note: 'Requires MAC address + payment ref before unlocking',
      },
      {
        tool: 'get_satellite_pass_and_weather',
        name: 'Orbital & Space Weather Pass',
        role: 'Starlink + NOAA-15/18/19 passes & SWPC Kp alerts',
        status: 'ready',
        note: 'Defaults to Pukekohe, NZ (-37.2033, 174.9036)',
      },
      {
        tool: 'check_starlink_telemetry',
        name: 'Dish Telemetry & QoS Watchdog',
        role: 'Ping, obstruction %, SNR, and QoS throttling state',
        status: 'simulated',
        note: 'Local gRPC dish daemon not connected in cloud preview',
      },
      {
        tool: 'broadcast_noaa_alert',
        name: 'NOAA Image & Alert Broadcast',
        role: 'Weather imagery & warnings to Portal / Telegram / Discord',
        status: channels.telegram || channels.discord ? 'ready' : 'partial',
        note:
          channels.telegram || channels.discord
            ? 'Captive Portal + external webhook channel active'
            : 'Captive Portal active (add Telegram/Discord env keys for external push)',
      },
      {
        tool: 'send_voucher_dispatch',
        name: 'SMS & Email Voucher Dispatcher',
        role: 'NZ phone auto-normalization, SMS webhook, Resend email & native links',
        status: channels.smsRelay || channels.emailRelay ? 'ready' : 'partial',
        note:
          channels.smsRelay && channels.emailRelay
            ? 'Server SMS webhook + Resend email relays active'
            : 'Native sms:/mailto: deep-links & preview ready (optional server relays supported)',
      },
    ],
    channels,
    defaultStation: { name: 'Pukekohe, NZ', lat: -37.2033, lon: 174.9036 },
  });
});

async function dispatchExternalBroadcast(
  message: string,
  channel: 'captive_portal' | 'telegram' | 'all'
): Promise<{ captivePortal: string; telegram: string; discord: string }> {
  const result = { captivePortal: channel === 'telegram' ? 'skipped' : 'queued', telegram: 'skipped', discord: 'skipped' };
  const channels = getBotChannels();

  if (channel === 'telegram' || channel === 'all') {
    if (!channels.telegram) {
      result.telegram = 'not_configured';
    } else {
      try {
        const token = process.env.TELEGRAM_BOT_TOKEN!.trim();
        const chatId = process.env.TELEGRAM_CHAT_ID!.trim();
        const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: message.slice(0, 500) }),
          signal: AbortSignal.timeout(7000),
        });
        result.telegram = tgRes.ok ? 'sent' : 'failed';
      } catch {
        result.telegram = 'failed';
      }
    }
  }

  if (channel === 'all') {
    if (!channels.discord) {
      result.discord = 'not_configured';
    } else {
      try {
        const discordUrl = process.env.DISCORD_WEBHOOK_URL!.trim();
        const dcRes = await fetch(discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: message.slice(0, 500) }),
          signal: AbortSignal.timeout(7000),
        });
        result.discord = dcRes.ok ? 'sent' : 'failed';
      } catch {
        result.discord = 'failed';
      }
    }
  }

  return result;
}

app.post('/api/bots/broadcast', requireAdmin, async (req: Request, res: Response) => {
  const alertType = String(req.body?.alert_type || 'push_network_notice');
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 500) : '';
  const channel = (['captive_portal', 'telegram', 'all'].includes(String(req.body?.channel))
    ? String(req.body?.channel)
    : 'captive_portal') as 'captive_portal' | 'telegram' | 'all';

  if (!message && alertType !== 'fetch_latest_image') {
    res.status(400).json({ error: 'Message text is required for broadcasts.' });
    return;
  }

  const delivery = await dispatchExternalBroadcast(message || 'NOAA latest imagery check requested.', channel);
  res.json({ ok: true, alertType, channel, delivery });
});

// ---------------- Telegram Webhook & Auto-Alert Broadcast ----------------
const alertRateLimit = new Map<string, { windowStart: number; count: number }>();
const smsRateLimit = new Map<string, { windowStart: number; count: number }>();

function checkRateLimit(
  map: Map<string, { windowStart: number; count: number }>,
  key: string,
  maxPerMin: number
): boolean {
  const now = Date.now();
  const bucket = map.get(key);
  if (!bucket || now - bucket.windowStart > 60_000) {
    map.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (bucket.count >= maxPerMin) return false;
  bucket.count += 1;
  return true;
}

app.get('/api/telegram/status', (_req: Request, res: Response) => {
  const channels = getBotChannels();
  const webhookSecretSet = Boolean((process.env.TELEGRAM_WEBHOOK_SECRET || '').trim().length >= 8);
  res.json({
    configured: channels.telegram,
    webhookSecretSet,
    webhookPath: '/api/telegram/webhook',
  });
});

app.post('/api/telegram/alert', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(alertRateLimit, req.ip || 'local', 15)) {
    res.status(429).json({ ok: false, error: 'Too many alert requests. Please wait a minute.' });
    return;
  }
  const kind = ['proximity', 'noaa_image', 'weather', 'test'].includes(String(req.body?.kind))
    ? String(req.body.kind)
    : 'proximity';
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 600) : '';
  if (!text) {
    res.status(400).json({ ok: false, error: 'Alert message text is required.' });
    return;
  }

  const prefix =
    kind === 'proximity'
      ? '🛰 SkyLink Proximity Alert'
      : kind === 'noaa_image'
        ? '🌦 NOAA Imagery Update'
        : kind === 'weather'
          ? '⚠️ SkyLink Weather Advisory'
          : '🔔 SkyLink Test Alert';

  const channels = getBotChannels();
  if (!channels.telegram) {
    res.json({
      ok: true,
      delivered: false,
      status: 'not_configured',
      reason: 'Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in server secrets to enable live Telegram delivery.',
    });
    return;
  }

  try {
    const token = process.env.TELEGRAM_BOT_TOKEN!.trim();
    const chatId = process.env.TELEGRAM_CHAT_ID!.trim();
    const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: `${prefix}\n${text}`,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(7000),
    });
    res.json({
      ok: true,
      delivered: tgRes.ok,
      status: tgRes.ok ? 'sent' : 'failed',
      httpStatus: tgRes.status,
    });
  } catch {
    res.json({ ok: true, delivered: false, status: 'failed', reason: 'Telegram API unreachable.' });
  }
});

app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
  const configuredSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const headerSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
  if (!configuredSecret) {
    res.status(503).json({ ok: false, error: 'Telegram webhook is disabled until TELEGRAM_WEBHOOK_SECRET is configured.' });
    return;
  }
  if (headerSecret.length !== configuredSecret.length || headerSecret !== configuredSecret) {
    res.status(401).json({ ok: false, error: 'Invalid Telegram webhook secret.' });
    return;
  }

  const message = req.body?.message;
  const chatId = message?.chat?.id ? String(message.chat.id) : '';
  const text = typeof message?.text === 'string' ? message.text.trim().slice(0, 300) : '';
  if (!chatId || !text) {
    res.json({ ok: true, ignored: true });
    return;
  }

  const cmd = text.split(/\s+/)[0].toLowerCase();
  let replyText = 'SkyLink NZ Bot Commands:\n/status — Station & link summary\n/kp — Live NOAA SWPC Kp-index\n/passes — Next NOAA passes over Pukekohe';

  if (cmd === '/kp') {
    const swpc = await fetchNoaaSwpcKp();
    replyText = swpc
      ? `NOAA SWPC Kp-Index: ${swpc.kpIndex} (${swpc.stormLevel})\nObserved: ${swpc.observedAt}`
      : 'NOAA SWPC Kp-index feed is currently unreachable.';
  } else if (cmd === '/status') {
    const swpc = await fetchNoaaSwpcKp();
    replyText = `SkyLink Command · Pukekohe, NZ (-37.2033, 174.9036)\nSWPC: ${
      swpc ? `Kp ${swpc.kpIndex} (${swpc.stormLevel})` : 'unreachable'
    }\nDish gRPC: local bridge not attached to cloud preview.`;
  } else if (cmd === '/passes') {
    const swpc = await fetchNoaaSwpcKp();
    const sats = (tleCache.data?.satellites || []).filter((s) => s.group === 'noaa');
    const sourceLabel = sats.length > 0 ? sats[0].source : 'ephemeris';
    replyText = `NOAA tracking active (${sats.length || 5} satellites, source: ${sourceLabel}) over Pukekohe, NZ.\nSWPC Kp: ${
      swpc ? swpc.kpIndex : 'unavailable'
    }\nOpen the Satellites → Pass Schedule table for exact AOS/LOS times.`;
  }

  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  let repliedOk = false;
  if (token) {
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: replyText }),
        signal: AbortSignal.timeout(7000),
      });
      repliedOk = tgRes.ok;
    } catch {
      repliedOk = false;
    }
  }

  res.json({ ok: true, command: cmd, replied: repliedOk });
});

// ---------------- Advanced SMS & Email Voucher Dispatch (No Twilio) ----------------
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const VOUCHER_CODE_REGEX = /^[A-Z0-9\-]{4,24}$/;
const EMAIL_REGEX = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}$/;
const PAYPAL_SUB_ID_REGEX = /^I-[A-Z0-9]{8,24}$/i;
const emailRateLimit = new Map<string, { windowStart: number; count: number }>();
const paypalRateLimit = new Map<string, { windowStart: number; count: number }>();

function normalizePhoneNumber(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (/^0[2-9]\d{6,10}$/.test(cleaned)) {
    // New Zealand local format (e.g. 021 123 4567 -> +64211234567)
    return `+64${cleaned.slice(1)}`;
  }
  if (/^64\d{7,10}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripCrlf(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function buildVoucherMessage(opts: {
  code: string;
  duration: string;
  guestName?: string;
  note?: string;
}): { subject: string; text: string; html: string } {
  const safeDuration = stripCrlf(opts.duration || 'Wi-Fi Pass').slice(0, 40);
  const safeName = stripCrlf(opts.guestName || '').slice(0, 60);
  const safeNote = stripCrlf(opts.note || '').slice(0, 140);
  const portalUrl = `https://skylink-nz.local/portal?code=${encodeURIComponent(opts.code)}`;

  const subject = `SkyLink NZ Wi-Fi Voucher: ${opts.code} (${safeDuration})`;
  const text = [
    safeName ? `Kia ora ${safeName},` : 'Kia ora,',
    '',
    `Here is your SkyLink NZ Starlink Wi-Fi access voucher (${safeDuration}):`,
    `Voucher Code: ${opts.code}`,
    safeNote ? `Note: ${safeNote}` : '',
    '',
    'To connect:',
    '1. Join the SkyLink NZ Wi-Fi network.',
    `2. Open the captive portal and enter ${opts.code}.`,
    `Direct portal link: ${portalUrl}`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const html = `
<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0b1120;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
    <div style="max-width:480px;margin:0 auto;background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:24px;">
      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">SkyLink NZ · Starlink Wi-Fi</div>
      <h2 style="margin:8px 0 4px;font-size:20px;color:#ffffff;">Your Wi-Fi Access Voucher</h2>
      <p style="margin:0 0 18px;font-size:13px;color:#94a3b8;">${safeName ? `Kia ora ${escapeHtml(safeName)} — ` : ''}${escapeHtml(safeDuration)} pass ready to activate.</p>
      <div style="background:#020617;border:1px solid #334155;border-radius:8px;padding:16px;text-align:center;">
        <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:.08em;">Voucher Code</div>
        <div style="margin-top:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:24px;font-weight:700;color:#38bdf8;letter-spacing:.12em;">${escapeHtml(opts.code)}</div>
      </div>
      ${safeNote ? `<p style="margin:14px 0 0;font-size:12px;color:#cbd5e1;"><strong>Note:</strong> ${escapeHtml(safeNote)}</p>` : ''}
      <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#94a3b8;">Join the <strong>SkyLink NZ</strong> Wi-Fi network and enter this code on the captive portal screen.</p>
    </div>
  </body>
</html>`.trim();

  return { subject, text, html };
}

async function performSmsDispatch(params: {
  rawPhone: string;
  code: string;
  duration: string;
  guestName?: string;
  note?: string;
}) {
  const normalizedPhone = normalizePhoneNumber(params.rawPhone);
  const code = params.code.trim().toUpperCase();
  if (!E164_PHONE_REGEX.test(normalizedPhone)) {
    return {
      ok: false as const,
      statusCode: 400,
      error: 'Enter a valid NZ or international phone number (e.g. 021 123 4567 or +64211234567).',
    };
  }
  if (!VOUCHER_CODE_REGEX.test(code)) {
    return {
      ok: false as const,
      statusCode: 400,
      error: 'Invalid voucher code format (4–24 uppercase letters, numbers, or dashes).',
    };
  }

  const msg = buildVoucherMessage({
    code,
    duration: params.duration,
    guestName: params.guestName,
    note: params.note,
  });
  const smsBody = [
    `SkyLink NZ Wi-Fi Voucher (${stripCrlf(params.duration || 'Wi-Fi Pass').slice(0, 32)})`,
    `Code: ${code}`,
    params.note ? `Note: ${stripCrlf(params.note).slice(0, 120)}` : '',
    'Join SkyLink Wi-Fi and enter this code on the portal.',
  ]
    .filter(Boolean)
    .join('\n');
  const nativeLink = `sms:${encodeURIComponent(normalizedPhone)}?&body=${encodeURIComponent(smsBody)}`;
  const cfg = getDispatchConfig();

  if (!cfg.smsRelayConfigured) {
    return {
      ok: true as const,
      sent: false,
      mode: 'native-ready' as const,
      status: 'ready_for_device' as const,
      normalizedPhone,
      preview: smsBody,
      nativeLink,
      subject: msg.subject,
      reason:
        'Ready to send via your device SMS app or copy text. Add optional SMS_WEBHOOK_URL in server secrets for automated gateway push.',
    };
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.smsWebhookToken) headers.Authorization = `Bearer ${cfg.smsWebhookToken}`;
    const relayRes = await fetch(cfg.smsWebhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: normalizedPhone,
        message: smsBody,
        code,
        duration: stripCrlf(params.duration || 'Wi-Fi Pass').slice(0, 40),
        source: 'skylink-command',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!relayRes.ok) {
      return {
        ok: true as const,
        sent: false,
        mode: 'native-ready' as const,
        status: 'relay_failed' as const,
        normalizedPhone,
        preview: smsBody,
        nativeLink,
        reason: `SMS webhook returned HTTP ${relayRes.status}. Use the native SMS app button or Copy fallback below.`,
      };
    }
    return {
      ok: true as const,
      sent: true,
      mode: 'server-relay' as const,
      status: 'queued' as const,
      normalizedPhone,
      preview: smsBody,
      nativeLink,
    };
  } catch {
    return {
      ok: true as const,
      sent: false,
      mode: 'native-ready' as const,
      status: 'relay_failed' as const,
      normalizedPhone,
      preview: smsBody,
      nativeLink,
      reason: 'SMS webhook unreachable. Use the native SMS app link or Copy fallback below.',
    };
  }
}

function sanitizePdfText(raw: string): string {
  // Helvetica standard font supports WinAnsi printable ASCII/Latin-1; strip unsupported glyphs safely.
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

async function generateVoucherPdfBuffer(opts: {
  code: string;
  duration: string;
  guestName?: string;
  note?: string;
  priceNzd?: number;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 520]); // Clean A6/ticket portrait card
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await doc.embedFont(StandardFonts.CourierBold);

  const code = sanitizePdfText(opts.code.toUpperCase()).slice(0, 24);
  const duration = sanitizePdfText(opts.duration || 'Wi-Fi Pass').slice(0, 40);
  const guestName = sanitizePdfText(opts.guestName || '').slice(0, 50);
  const note = sanitizePdfText(opts.note || '').slice(0, 120);
  const issuedNz = sanitizePdfText(
    new Date().toLocaleString('en-NZ', {
      timeZone: 'Pacific/Auckland',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) + ' NZ'
  );

  // Outer frame
  page.drawRectangle({
    x: 18,
    y: 18,
    width: 384,
    height: 484,
    color: rgb(0.97, 0.98, 0.995),
    borderColor: rgb(0.8, 0.85, 0.9),
    borderWidth: 1,
  });

  // Branded dark-navy header band
  page.drawRectangle({ x: 18, y: 408, width: 384, height: 94, color: rgb(0.04, 0.08, 0.16) });
  // Sky-blue accent stripe
  page.drawRectangle({ x: 18, y: 404, width: 384, height: 4, color: rgb(0.22, 0.74, 0.97) });

  page.drawText('SKYLINK NZ', {
    x: 40,
    y: 468,
    size: 11,
    font: fontBold,
    color: rgb(0.22, 0.74, 0.97),
  });
  page.drawText('Starlink Wi-Fi Access Voucher', {
    x: 40,
    y: 440,
    size: 20,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('VoWiFi Ready  |  Pukekohe, New Zealand', {
    x: 40,
    y: 422,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.7, 0.78, 0.88),
  });

  // Greeting line
  const greeting = guestName ? `Kia ora ${guestName}, your pass is ready.` : 'Kia ora, your Wi-Fi access pass is ready.';
  page.drawText(greeting, {
    x: 40,
    y: 374,
    size: 11.5,
    font: fontBold,
    color: rgb(0.09, 0.13, 0.2),
  });

  // Highlighted voucher code card
  page.drawRectangle({
    x: 40,
    y: 274,
    width: 340,
    height: 82,
    color: rgb(0.02, 0.04, 0.09),
    borderColor: rgb(0.22, 0.74, 0.97),
    borderWidth: 1.5,
  });
  page.drawText('VOUCHER CODE', {
    x: 162,
    y: 334,
    size: 9,
    font: fontBold,
    color: rgb(0.58, 0.68, 0.8),
  });
  const codeSize = code.length > 14 ? 19 : 24;
  const approxWidth = code.length * codeSize * 0.6;
  const codeX = Math.max(52, 210 - approxWidth / 2);
  page.drawText(code, {
    x: codeX,
    y: 298,
    size: codeSize,
    font: fontMono,
    color: rgb(0.22, 0.74, 0.97),
  });

  // Details grid
  const drawDetailRow = (label: string, value: string, y: number) => {
    page.drawText(label, { x: 40, y, size: 9.5, font: fontBold, color: rgb(0.39, 0.45, 0.55) });
    page.drawText(value, { x: 148, y, size: 10, font: fontRegular, color: rgb(0.09, 0.13, 0.2) });
    page.drawLine({
      start: { x: 40, y: y - 7 },
      end: { x: 380, y: y - 7 },
      thickness: 0.5,
      color: rgb(0.86, 0.89, 0.93),
    });
  };

  let rowY = 244;
  drawDetailRow('Pass Duration', duration, rowY);
  rowY -= 24;
  if (typeof opts.priceNzd === 'number' && Number.isFinite(opts.priceNzd) && opts.priceNzd > 0) {
    drawDetailRow('Amount Paid', `$${opts.priceNzd.toFixed(2)} NZD`, rowY);
    rowY -= 24;
  }
  drawDetailRow('Issued', issuedNz, rowY);
  rowY -= 24;
  if (note) {
    drawDetailRow('Note', note.slice(0, 44), rowY);
    rowY -= 24;
  }

  // How to connect box
  const boxTop = Math.max(115, rowY - 6);
  page.drawText('HOW TO CONNECT', {
    x: 40,
    y: boxTop,
    size: 9.5,
    font: fontBold,
    color: rgb(0.07, 0.36, 0.56),
  });
  const steps = [
    '1. Connect your phone or laptop to the "SkyLink NZ" Wi-Fi network.',
    '2. When the captive portal opens, enter your voucher code above.',
    '3. Tap "Apply" and accept the Fair Use & Privacy Terms.',
    `4. Direct link: skylink-nz.local/portal?code=${code}`,
  ];
  let sy = boxTop - 18;
  for (const step of steps) {
    page.drawText(step, {
      x: 40,
      y: sy,
      size: 9,
      font: fontRegular,
      color: rgb(0.24, 0.3, 0.38),
    });
    sy -= 15;
  }

  // Footer
  page.drawText('Keep this PDF ticket for your records. Supports Spark, One NZ & 2degrees VoWiFi.', {
    x: 40,
    y: 38,
    size: 8,
    font: fontRegular,
    color: rgb(0.45, 0.52, 0.6),
  });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function performEmailDispatch(params: {
  rawEmail: string;
  code: string;
  duration: string;
  guestName?: string;
  note?: string;
  priceNzd?: number;
  attachPdf?: boolean;
}) {
  const email = stripCrlf(params.rawEmail).toLowerCase();
  const code = params.code.trim().toUpperCase();
  if (!EMAIL_REGEX.test(email) || email.length > 254) {
    return {
      ok: false as const,
      statusCode: 400,
      error: 'Enter a valid email address (e.g. guest@example.co.nz).',
    };
  }
  if (!VOUCHER_CODE_REGEX.test(code)) {
    return {
      ok: false as const,
      statusCode: 400,
      error: 'Invalid voucher code format (4–24 uppercase letters, numbers, or dashes).',
    };
  }

  const msg = buildVoucherMessage({
    code,
    duration: params.duration,
    guestName: params.guestName,
    note: params.note,
  });
  const pdfFilename = `skylink-voucher-${code.toLowerCase()}.pdf`;
  const pdfUrl = `/api/dispatch/voucher-pdf?code=${encodeURIComponent(code)}&duration=${encodeURIComponent(
    stripCrlf(params.duration || 'Wi-Fi Pass').slice(0, 40)
  )}${params.guestName ? `&guestName=${encodeURIComponent(stripCrlf(params.guestName).slice(0, 60))}` : ''}${
    params.note ? `&note=${encodeURIComponent(stripCrlf(params.note).slice(0, 120))}` : ''
  }${typeof params.priceNzd === 'number' && params.priceNzd > 0 ? `&price=${encodeURIComponent(String(params.priceNzd))}` : ''}`;

  const nativeLink = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.text)}`;
  const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.text)}`;
  const cfg = getDispatchConfig();
  const shouldAttachPdf = params.attachPdf !== false;

  if (!cfg.emailRelayConfigured) {
    return {
      ok: true as const,
      sent: false,
      mode: 'native-ready' as const,
      status: 'ready_for_device' as const,
      email,
      subject: msg.subject,
      preview: msg.text,
      htmlPreview: msg.html,
      nativeLink,
      gmailComposeUrl,
      pdfUrl,
      pdfFilename,
      pdfAttached: false,
      reason:
        'PDF ticket is ready to download and open in Gmail/Mail. Add RESEND_API_KEY and EMAIL_FROM in server secrets for automatic PDF email delivery.',
    };
  }

  try {
    let attachments: Array<{ filename: string; content: string }> | undefined;
    if (shouldAttachPdf) {
      const pdfBuf = await generateVoucherPdfBuffer({
        code,
        duration: params.duration,
        guestName: params.guestName,
        note: params.note,
        priceNzd: params.priceNzd,
      });
      attachments = [{ filename: pdfFilename, content: pdfBuf.toString('base64') }];
    }

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.emailFrom,
        to: [email],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        ...(attachments ? { attachments } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!emailRes.ok) {
      return {
        ok: true as const,
        sent: false,
        mode: 'native-ready' as const,
        status: 'relay_failed' as const,
        email,
        subject: msg.subject,
        preview: msg.text,
        htmlPreview: msg.html,
        nativeLink,
        gmailComposeUrl,
        pdfUrl,
        pdfFilename,
        pdfAttached: false,
        reason: `Resend API returned HTTP ${emailRes.status}. Download the PDF ticket or open Gmail compose below.`,
      };
    }
    const json = (await emailRes.json().catch(() => ({}))) as { id?: string };
    return {
      ok: true as const,
      sent: true,
      mode: 'server-relay' as const,
      status: 'sent' as const,
      email,
      messageId: json.id || null,
      subject: msg.subject,
      preview: msg.text,
      nativeLink,
      gmailComposeUrl,
      pdfUrl,
      pdfFilename,
      pdfAttached: Boolean(attachments),
    };
  } catch {
    return {
      ok: true as const,
      sent: false,
      mode: 'native-ready' as const,
      status: 'relay_failed' as const,
      email,
      subject: msg.subject,
      preview: msg.text,
      htmlPreview: msg.html,
      nativeLink,
      gmailComposeUrl,
      pdfUrl,
      pdfFilename,
      pdfAttached: false,
      reason: 'Resend API unreachable. Download the PDF ticket or use Gmail compose below.',
    };
  }
}

app.get('/api/dispatch/status', (_req: Request, res: Response) => {
  const cfg = getDispatchConfig();
  res.json({
    smsRelayConfigured: cfg.smsRelayConfigured,
    emailRelayConfigured: cfg.emailRelayConfigured,
    oppoDeviceLabel: cfg.oppoDeviceLabel,
    adminPhoneCount: cfg.adminAlertPhones.length,
    nativeFallbackReady: true,
  });
});

app.get('/api/dispatch/voucher-pdf', requireAdmin, async (req: Request, res: Response) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  if (!VOUCHER_CODE_REGEX.test(code)) {
    res.status(400).json({ ok: false, error: 'Invalid voucher code.' });
    return;
  }
  const duration = String(req.query.duration || 'Wi-Fi Pass').slice(0, 40);
  const guestName = typeof req.query.guestName === 'string' ? req.query.guestName.slice(0, 60) : '';
  const note = typeof req.query.note === 'string' ? req.query.note.slice(0, 120) : '';
  const priceRaw = Number(req.query.price);
  const priceNzd = Number.isFinite(priceRaw) && priceRaw > 0 ? priceRaw : undefined;

  try {
    const pdfBuf = await generateVoucherPdfBuffer({ code, duration, guestName, note, priceNzd });
    const filename = `skylink-voucher-${code.toLowerCase()}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuf);
  } catch {
    res.status(500).json({ ok: false, error: 'Failed to generate voucher PDF ticket.' });
  }
});

app.post('/api/dispatch/sms', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(smsRateLimit, req.ip || 'local', 20)) {
    res.status(429).json({ ok: false, error: 'SMS rate limit reached. Please wait a minute.' });
    return;
  }
  const result = await performSmsDispatch({
    rawPhone: String(req.body?.to || ''),
    code: String(req.body?.code || ''),
    duration: String(req.body?.duration || 'Wi-Fi Pass'),
    guestName: typeof req.body?.guestName === 'string' ? req.body.guestName : '',
    note: typeof req.body?.note === 'string' ? req.body.note : '',
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ ok: false, error: result.error });
    return;
  }
  res.json(result);
});

app.post('/api/dispatch/email', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(emailRateLimit, req.ip || 'local', 20)) {
    res.status(429).json({ ok: false, error: 'Email rate limit reached. Please wait a minute.' });
    return;
  }
  const priceRaw = Number(req.body?.priceNzd);
  const result = await performEmailDispatch({
    rawEmail: String(req.body?.to || ''),
    code: String(req.body?.code || ''),
    duration: String(req.body?.duration || 'Wi-Fi Pass'),
    guestName: typeof req.body?.guestName === 'string' ? req.body.guestName : '',
    note: typeof req.body?.note === 'string' ? req.body.note : '',
    priceNzd: Number.isFinite(priceRaw) && priceRaw > 0 ? priceRaw : undefined,
    attachPdf: req.body?.attachPdf !== false,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ ok: false, error: result.error });
    return;
  }
  res.json(result);
});

// ---------------- Oppo A6X Android SMS Notification Webhook ----------------
const oppoRateLimit = new Map<string, { windowStart: number; count: number }>();

app.get('/api/oppo-sms/status', (_req: Request, res: Response) => {
  const cfg = getDispatchConfig();
  res.json({
    webhookConfigured: cfg.smsRelayConfigured,
    deviceLabel: cfg.oppoDeviceLabel,
    adminPhoneCount: cfg.adminAlertPhones.length,
    adminPhonesMasked: cfg.adminAlertPhones.map(maskPhone),
    notifyPath: '/api/oppo-sms/notify',
  });
});

app.post('/api/oppo-sms/notify', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(oppoRateLimit, req.ip || 'local', 20)) {
    res.status(429).json({ ok: false, error: 'Oppo A6X SMS rate limit reached. Please wait a minute.' });
    return;
  }

  const cfg = getDispatchConfig();
  const kind = ['voucher', 'satellite_alert', 'weather', 'test'].includes(String(req.body?.kind))
    ? (String(req.body.kind) as 'voucher' | 'satellite_alert' | 'weather' | 'test')
    : 'satellite_alert';
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 480) : '';
  const candidateRecipients = req.body?.recipients ?? req.body?.phones ?? req.body?.to;
  const rawRecipients = Array.isArray(candidateRecipients)
    ? candidateRecipients.map((v: unknown) => String(v)).join(',')
    : typeof candidateRecipients === 'string'
      ? candidateRecipients
      : '';

  if (!rawMessage) {
    res.status(400).json({ ok: false, error: 'Notification message text is required.' });
    return;
  }

  const explicitPhones = parseAdminPhoneList(rawRecipients);
  const targets = explicitPhones.length > 0 ? explicitPhones : cfg.adminAlertPhones;
  const prefix =
    kind === 'satellite_alert'
      ? '[SkyLink SAT ALERT]'
      : kind === 'voucher'
        ? '[SkyLink VOUCHER]'
        : kind === 'weather'
          ? '[SkyLink WEATHER]'
          : `[${cfg.oppoDeviceLabel} TEST]`;
  const smsText = `${prefix} ${rawMessage}`.slice(0, 520);
  const priority = kind === 'satellite_alert' || kind === 'weather' ? 'high' : 'normal';

  if (targets.length === 0) {
    res.json({
      ok: true,
      delivered: false,
      status: 'no_recipients',
      device: cfg.oppoDeviceLabel,
      preview: smsText,
      reason: 'Add administrator NZ phone numbers in ADMIN_ALERT_PHONES (server env) or in the Oppo A6X Alerts field.',
    });
    return;
  }

  if (!cfg.smsRelayConfigured) {
    res.json({
      ok: true,
      delivered: false,
      status: 'not_configured',
      device: cfg.oppoDeviceLabel,
      recipients: targets.map(maskPhone),
      recipientCount: targets.length,
      preview: smsText,
      nativeLink: `sms:${encodeURIComponent(targets[0])}?&body=${encodeURIComponent(smsText)}`,
      reason: `Configure SMS_WEBHOOK_URL (your ${cfg.oppoDeviceLabel} Android HTTPS webhook) in server secrets for instant automated texting.`,
    });
    return;
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.smsWebhookToken) headers.Authorization = `Bearer ${cfg.smsWebhookToken}`;

  let deliveredCount = 0;
  let failedCount = 0;
  for (const recipient of targets) {
    try {
      const hookRes = await fetch(cfg.smsWebhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          device: cfg.oppoDeviceLabel,
          channel: 'android-sms-webhook',
          kind,
          priority,
          to: recipient,
          message: smsText,
          timestamp: new Date().toISOString(),
          source: 'skylink-command',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (hookRes.ok) deliveredCount += 1;
      else failedCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  res.json({
    ok: true,
    delivered: deliveredCount > 0,
    status: deliveredCount === targets.length ? 'sent' : deliveredCount > 0 ? 'partial' : 'failed',
    device: cfg.oppoDeviceLabel,
    deliveredCount,
    failedCount,
    recipientCount: targets.length,
    recipients: targets.map(maskPhone),
    preview: smsText,
  });
});

// ---------------- Live PayPal Subscriptions API ----------------
async function getPayPalAccessToken(): Promise<string | null> {
  const cfg = getPayPalConfig();
  if (!cfg.configured) return null;
  const auth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  const tokenRes = await fetch(`${cfg.baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(9000),
  });
  if (!tokenRes.ok) return null;
  const json = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
  return json.access_token || null;
}

app.get('/api/paypal/status', (_req: Request, res: Response) => {
  const cfg = getPayPalConfig();
  res.json({
    configured: cfg.configured,
    mode: cfg.mode,
    webhookConfigured: cfg.webhookConfigured,
    plans: cfg.plans.map(({ paypalPlanId: _omit, ...rest }) => rest),
  });
});

app.post('/api/paypal/subscriptions/create', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(paypalRateLimit, req.ip || 'local', 15)) {
    res.status(429).json({ ok: false, error: 'Too many PayPal requests. Please wait a minute.' });
    return;
  }
  const cfg = getPayPalConfig();
  const planId = String(req.body?.planId || '').trim();
  const subscriberName = stripCrlf(String(req.body?.subscriberName || '')).slice(0, 80);
  const email = stripCrlf(String(req.body?.email || '')).toLowerCase();
  const plan = cfg.plans.find((p) => p.id === planId);

  if (!plan) {
    res.status(400).json({ ok: false, error: 'Unknown subscription plan selected.' });
    return;
  }
  if (!EMAIL_REGEX.test(email)) {
    res.status(400).json({ ok: false, error: 'Enter a valid subscriber email address.' });
    return;
  }

  if (!cfg.configured || !plan.paypalPlanId) {
    res.json({
      ok: true,
      live: false,
      status: 'not_configured',
      mode: cfg.mode,
      plan: { id: plan.id, name: plan.name, priceNzd: plan.priceNzd, billingCycle: plan.billingCycle },
      reason: !cfg.configured
        ? 'Add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in server secrets to create live PayPal billing agreements.'
        : `Add the PayPal Billing Plan ID env var for "${plan.name}" to enable live checkout.`,
    });
    return;
  }

  const returnBase = typeof req.headers.origin === 'string' && /^https?:\/\//i.test(req.headers.origin)
    ? req.headers.origin
    : 'https://skylink-nz.local';

  try {
    const token = await getPayPalAccessToken();
    if (!token) {
      res.status(502).json({ ok: false, error: 'Unable to authenticate with PayPal API. Check server credentials.' });
      return;
    }
    const subRes = await fetch(`${cfg.baseUrl}/v1/billing/subscriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        plan_id: plan.paypalPlanId,
        subscriber: {
          name: { given_name: subscriberName || 'SkyLink Guest' },
          email_address: email,
        },
        application_context: {
          brand_name: 'SkyLink NZ Wi-Fi',
          locale: 'en-NZ',
          user_action: 'SUBSCRIBE_NOW',
          return_url: `${returnBase}/?paypal=approved`,
          cancel_url: `${returnBase}/?paypal=cancelled`,
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    const subJson = (await subRes.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      links?: Array<{ rel?: string; href?: string }>;
      message?: string;
    };
    if (!subRes.ok) {
      res.status(502).json({
        ok: false,
        error: subJson.message || `PayPal API returned HTTP ${subRes.status}.`,
      });
      return;
    }
    const approveUrl = subJson.links?.find((l) => l.rel === 'approve')?.href || null;
    res.json({
      ok: true,
      live: true,
      mode: cfg.mode,
      subscriptionId: subJson.id || null,
      status: subJson.status || 'APPROVAL_PENDING',
      approveUrl,
      plan: { id: plan.id, name: plan.name, priceNzd: plan.priceNzd, billingCycle: plan.billingCycle },
    });
  } catch {
    res.status(502).json({ ok: false, error: 'Unable to reach PayPal Subscriptions API.' });
  }
});

app.post('/api/paypal/subscriptions/verify', requireAdmin, async (req: Request, res: Response) => {
  if (!checkRateLimit(paypalRateLimit, req.ip || 'local', 20)) {
    res.status(429).json({ ok: false, error: 'Too many PayPal lookup requests.' });
    return;
  }
  const subId = String(req.body?.subscriptionId || '').trim().toUpperCase();
  if (!PAYPAL_SUB_ID_REGEX.test(subId)) {
    res.status(400).json({ ok: false, error: 'Enter a valid PayPal Subscription ID (e.g. I-BW452GLLEP1G).' });
    return;
  }
  const cfg = getPayPalConfig();
  if (!cfg.configured) {
    res.json({
      ok: true,
      live: false,
      status: 'not_configured',
      subscriptionId: subId,
      reason: 'PayPal server credentials are not configured yet; add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.',
    });
    return;
  }
  try {
    const token = await getPayPalAccessToken();
    if (!token) {
      res.status(502).json({ ok: false, error: 'PayPal OAuth authentication failed.' });
      return;
    }
    const lookupRes = await fetch(`${cfg.baseUrl}/v1/billing/subscriptions/${encodeURIComponent(subId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(9000),
    });
    const lookupJson = (await lookupRes.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      plan_id?: string;
      start_time?: string;
      subscriber?: { email_address?: string; name?: { given_name?: string; surname?: string } };
      billing_info?: { next_billing_time?: string; last_payment?: { amount?: { value?: string; currency_code?: string } } };
    };
    if (!lookupRes.ok) {
      res.status(lookupRes.status === 404 ? 404 : 502).json({
        ok: false,
        error: lookupRes.status === 404 ? `Subscription ${subId} not found in PayPal ${cfg.mode}.` : `PayPal returned HTTP ${lookupRes.status}.`,
      });
      return;
    }
    res.json({
      ok: true,
      live: true,
      mode: cfg.mode,
      subscriptionId: lookupJson.id || subId,
      status: lookupJson.status || 'UNKNOWN',
      planId: lookupJson.plan_id || null,
      subscriberEmail: lookupJson.subscriber?.email_address || null,
      subscriberName: [lookupJson.subscriber?.name?.given_name, lookupJson.subscriber?.name?.surname]
        .filter(Boolean)
        .join(' ') || null,
      nextBillingTime: lookupJson.billing_info?.next_billing_time || null,
      lastPayment: lookupJson.billing_info?.last_payment?.amount || null,
    });
  } catch {
    res.status(502).json({ ok: false, error: 'Unable to reach PayPal API to verify subscription.' });
  }
});

app.post('/api/paypal/webhook', async (req: Request, res: Response) => {
  const cfg = getPayPalConfig();
  if (!cfg.configured || !cfg.webhookConfigured || !cfg.webhookId) {
    res.status(503).json({
      ok: false,
      error: 'PayPal webhook verification is not configured. Event was not accepted.',
    });
    return;
  }
  const eventType = String(req.body?.event_type || '');
  const resource = req.body?.resource && typeof req.body.resource === 'object' ? req.body.resource : {};

  {
    try {
      const token = await getPayPalAccessToken();
      if (!token) {
        res.status(502).json({ ok: false, error: 'Unable to verify PayPal webhook signature.' });
        return;
      }
      const verifyRes = await fetch(`${cfg.baseUrl}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transmission_id: req.headers['paypal-transmission-id'],
          transmission_time: req.headers['paypal-transmission-time'],
          cert_url: req.headers['paypal-cert-url'],
          auth_algo: req.headers['paypal-auth-algo'],
          transmission_sig: req.headers['paypal-transmission-sig'],
          webhook_id: cfg.webhookId,
          webhook_event: req.body,
        }),
        signal: AbortSignal.timeout(9000),
      });
      const verifyJson = (await verifyRes.json().catch(() => ({}))) as { verification_status?: string };
      if (!verifyRes.ok || verifyJson.verification_status !== 'SUCCESS') {
        res.status(401).json({ ok: false, error: 'PayPal webhook signature verification failed.' });
        return;
      }
    } catch {
      res.status(502).json({ ok: false, error: 'PayPal webhook verification error.' });
      return;
    }
  }

  console.log(`[PayPal Webhook] ${eventType || 'UNKNOWN'} · id=${String((resource as { id?: string }).id || 'n/a')}`);
  res.json({ ok: true, received: true, eventType, verified: true, processed: false, note: 'Signature verified. Durable idempotent event processing and entitlement updates are not enabled yet.' });
});

// ---------------- System Health Diagnostics ----------------
app.get('/api/health', (_req: Request, res: Response) => {
  const ai = getAiStatus();
  const channels = getBotChannels();
  const dispatch = getDispatchConfig();
  const paypal = getPayPalConfig();
  const sats = tleCache.data?.satellites || [];
  const celestrakLiveCount = sats.filter((s) => s.source === 'celestrak').length;

  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
    ai,
    telegram: {
      configured: channels.telegram,
      webhookSecretSet: Boolean((process.env.TELEGRAM_WEBHOOK_SECRET || '').trim().length >= 8),
    },
    discord: { configured: channels.discord },
    dispatch: {
      smsRelayConfigured: dispatch.smsRelayConfigured,
      emailRelayConfigured: dispatch.emailRelayConfigured,
      nativeFallbackReady: true,
    },
    paypal: {
      configured: paypal.configured,
      mode: paypal.mode,
      webhookConfigured: paypal.webhookConfigured,
    },
    caches: {
      satellitesCached: sats.length,
      celestrakLiveCount,
      swpcCached: Boolean(spaceWeatherCache?.data),
      weatherStationsCached: Array.isArray((nzGridCache?.data as { stations?: unknown[] } | undefined)?.stations)
        ? ((nzGridCache?.data as { stations: unknown[] }).stations.length)
        : 0,
      radarFramesCached: radarManifestCache?.data.frames.length || 0,
    },
  });
});

// ---------------- Hybrid AI Orchestrator (OpenAI + Groq + 5 Sub-Bots) ----------------
const ALLOWED_ROLES = new Set(['auto', 'triage', 'ops', 'weather', 'revenue']);
const ALLOWED_PROFILES = new Set(['hybrid', 'groq-fast', 'openai-deep', 'local-tools']);
const MAC_REGEX = /^([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}$/;

const ORCHESTRATOR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'manage_hotspot_access',
      description:
        "Hotspot Concierge & Billing Bot: Checks data balance, verifies PayPal/voucher payments, and unlocks or throttles a user's MAC address on the Wi-Fi hotspot.",
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['check_balance', 'verify_payment', 'unlock_mac', 'revoke_mac'] },
          mac_address: { type: 'string', description: 'Client MAC address (AA:BB:CC:DD:EE:FF).' },
          payment_reference: { type: 'string', description: 'PayPal transaction ID or voucher code.' },
          duration_minutes: { type: 'integer', description: 'Minutes of internet access to grant.' },
        },
        required: ['action', 'mac_address'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_satellite_pass_and_weather',
      description:
        'Orbital & Weather Pass Bot: Queries CelesTrak TLE data for upcoming Starlink/NOAA passes and NOAA SWPC for geomagnetic Kp-index alerts.',
      parameters: {
        type: 'object',
        properties: {
          satellite_group: { type: 'string', enum: ['starlink', 'noaa', 'all'] },
          latitude: { type: 'number', description: 'Latitude of hotspot dish (default -37.2033).' },
          longitude: { type: 'number', description: 'Longitude of hotspot dish (default 174.9036).' },
          include_space_weather: { type: 'boolean' },
        },
        required: ['satellite_group'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_starlink_telemetry',
      description:
        'Dish Telemetry & QoS Watchdog: Fetches live gRPC stats from the Starlink dish including ping, obstruction percentage, SNR, and current QoS throttling state.',
      parameters: {
        type: 'object',
        properties: {
          metric_filter: { type: 'string', enum: ['full_status', 'obstructions', 'latency_snr', 'qos_state'] },
        },
        required: ['metric_filter'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'broadcast_noaa_alert',
      description:
        'NOAA Image & Alert Broadcast Bot: Retrieves the latest decoded NOAA weather image URL or pushes an alert to hotspot users and Telegram/Discord.',
      parameters: {
        type: 'object',
        properties: {
          alert_type: { type: 'string', enum: ['fetch_latest_image', 'push_weather_warning', 'push_network_notice'] },
          message: { type: 'string' },
          channel: { type: 'string', enum: ['captive_portal', 'telegram', 'all'] },
        },
        required: ['alert_type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_voucher_dispatch',
      description:
        'SMS & Email Voucher Dispatcher Bot: Sends or prepares a Wi-Fi voucher via NZ-normalized SMS or formatted Email (no Twilio; supports optional server relays plus native sms:/mailto: links).',
      parameters: {
        type: 'object',
        properties: {
          channel: { type: 'string', enum: ['sms', 'email'] },
          recipient: { type: 'string', description: 'Phone number (e.g. 021 123 4567 or +64211234567) or email address.' },
          code: { type: 'string', description: 'Voucher code (e.g. NZ-FREE-WIFI).' },
          duration: { type: 'string', description: 'Pass duration label (e.g. 24 Hours).' },
          note: { type: 'string', description: 'Optional guest note (e.g. Bay 4 Campervan).' },
        },
        required: ['channel', 'recipient', 'code'],
      },
    },
  },
];

const ORCHESTRATOR_SYSTEM_PROMPT = `You are the central AI orchestrator for SkyLink Command, a Starlink & NOAA Satellite Wi-Fi Hotspot platform in New Zealand.
Route requests across five specialized sub-bots via your available tools:
1. Hotspot Concierge & Billing Bot (manage_hotspot_access): Require a user's MAC address and payment confirmation/voucher before granting or extending access.
2. Orbital & Space Weather Pass Bot (get_satellite_pass_and_weather): Default to Pukekohe, New Zealand (-37.2033, 174.9036) unless another location is specified. Include NOAA-15, NOAA-18, NOAA-19 and Starlink plus NOAA SWPC Kp-index alerts.
3. Dish Telemetry & QoS Watchdog (check_starlink_telemetry): Always inspect telemetry first when slow speeds, spikes, or drops are reported.
4. NOAA Image & Alert Broadcast Bot (broadcast_noaa_alert): Fetch latest decoded imagery or push alerts to captive portal / Telegram / Discord.
5. SMS & Email Voucher Dispatcher Bot (send_voucher_dispatch): Dispatch or prepare Wi-Fi vouchers over SMS or Email with NZ phone normalization (no Twilio).

Operational Rules:
- Keep responses concise, structured, and easy to read on a mobile captive portal screen.
- Never invent live telemetry, pass times, email/SMS deliveries, or payment statuses—always call the corresponding tool first.
- Use conversation history to retain MAC addresses, voucher codes, and station context across follow-up turns.
- If a local daemon or optional relay is offline/unconfigured, state that plainly and give concise next steps.`;

interface ToolExecutionOutput {
  event: {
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
  };
  data: Record<string, unknown>;
  clientAction?: Record<string, unknown>;
}

async function executeOrchestratorTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<ToolExecutionOutput> {
  if (toolName === 'manage_hotspot_access') {
    const action = ['check_balance', 'verify_payment', 'unlock_mac', 'revoke_mac'].includes(String(rawArgs.action))
      ? String(rawArgs.action)
      : 'check_balance';
    const mac = String(rawArgs.mac_address || '').trim().toUpperCase();
    const paymentRef = String(rawArgs.payment_reference || '').trim().toUpperCase();
    const durationMin = Math.max(15, Math.min(10080, Number(rawArgs.duration_minutes) || 1440));

    if (!MAC_REGEX.test(mac)) {
      return {
        event: {
          tool: 'manage_hotspot_access',
          botLabel: 'Concierge & Billing',
          args: { action, mac_address: mac || '(missing)' },
          status: 'requires_info',
          summary: 'Valid MAC address (AA:BB:CC:DD:EE:FF) is required before access checks or unlocks.',
        },
        data: { ok: false, error: 'Missing or invalid MAC address format (expected AA:BB:CC:DD:EE:FF).' },
      };
    }

    if (action === 'unlock_mac' && !paymentRef) {
      return {
        event: {
          tool: 'manage_hotspot_access',
          botLabel: 'Concierge & Billing',
          args: { action, mac_address: mac, duration_minutes: durationMin },
          status: 'requires_info',
          summary: `Blocked unlock for ${mac}: payment reference (PayPal ID or voucher) required first.`,
        },
        data: { ok: false, error: 'Payment verification required before unlocking MAC.' },
      };
    }

    return {
      event: {
        tool: 'manage_hotspot_access',
        botLabel: 'Concierge & Billing',
        args: { action, mac_address: mac, payment_reference: paymentRef || undefined, duration_minutes: durationMin },
        status: 'requires_info',
        summary: `Preview only: no authenticated router adapter is connected, so ${action} was not executed for ${mac}.`,
      },
      data: {
        ok: false,
        executed: false,
        action,
        mac_address: mac,
        payment_reference: paymentRef || null,
        duration_minutes: durationMin,
        status: 'router_adapter_not_connected',
        note: 'No router-side change was made. Connect and authorize a supported vendor adapter before attempting access control.',
      },
    };
  }

  if (toolName === 'get_satellite_pass_and_weather') {
    const group = ['starlink', 'noaa', 'all'].includes(String(rawArgs.satellite_group))
      ? String(rawArgs.satellite_group)
      : 'all';
    const lat = Number.isFinite(Number(rawArgs.latitude)) ? Number(rawArgs.latitude) : -37.2033;
    const lon = Number.isFinite(Number(rawArgs.longitude)) ? Number(rawArgs.longitude) : 174.9036;
    const includeSpace = rawArgs.include_space_weather !== false;
    const swpc = includeSpace ? await fetchNoaaSwpcKp() : null;

    // Compute upcoming passes (>=10 deg elevation over next 12h) from cached TLEs or labeled ephemeris fallback
    const sourceSats =
      tleCache.data && tleCache.data.satellites.length > 0
        ? tleCache.data.satellites
        : BASE_SATELLITES.map((s) => ({
            name: s.name,
            group: s.group,
            downlink: s.downlink,
            line1: s.fallbackTle[0],
            line2: s.fallbackTle[1],
            source: s.fallbackSource,
          }));
    const filteredSats =
      group === 'all' ? sourceSats : sourceSats.filter((s) => s.group === group);
    const obsGd = {
      longitude: satellite.degreesToRadians(lon),
      latitude: satellite.degreesToRadians(lat),
      height: 0.06,
    };
    const nowMs = Date.now();
    const upcomingPasses: Array<{
      name: string;
      source: string;
      aosNz: string;
      peakNz: string;
      losNz: string;
      maxElDeg: number;
      downlink: string;
      aosMs: number;
    }> = [];
    const fmtNz = (ms: number) =>
      new Date(ms).toLocaleString('en-NZ', {
        timeZone: 'Pacific/Auckland',
        hour12: true,
        hour: '2-digit',
        minute: '2-digit',
        day: 'numeric',
        month: 'short',
      });

    for (const s of filteredSats) {
      try {
        const satrec = satellite.twoline2satrec(s.line1, s.line2);
        let inPass = false;
        let aosMs = 0;
        let peakMs = 0;
        let maxEl = -90;
        for (let m = 0; m <= 720; m += 1) {
          const tMs = nowMs + m * 60_000;
          const pv = satellite.propagate(satrec, new Date(tMs));
          if (!pv || !pv.position || typeof pv.position === 'boolean') continue;
          const gmst = satellite.gstime(new Date(tMs));
          const ecf = satellite.eciToEcf(pv.position, gmst);
          const look = satellite.ecfToLookAngles(obsGd, ecf);
          const el = satellite.radiansToDegrees(look.elevation);
          if (el >= 10) {
            if (!inPass) {
              inPass = true;
              aosMs = tMs;
              peakMs = tMs;
              maxEl = el;
            } else if (el > maxEl) {
              maxEl = el;
              peakMs = tMs;
            }
          } else if (inPass) {
            upcomingPasses.push({
              name: s.name,
              source: s.source,
              aosNz: fmtNz(aosMs),
              peakNz: fmtNz(peakMs),
              losNz: fmtNz(tMs),
              maxElDeg: Number(maxEl.toFixed(1)),
              downlink: s.downlink,
              aosMs,
            });
            break;
          }
        }
      } catch {
        // Skip invalid TLE
      }
    }
    upcomingPasses.sort((a, b) => a.aosMs - b.aosMs);
    const topPasses = upcomingPasses.slice(0, 3);
    const nextSummary = topPasses[0]
      ? `Next ${group.toUpperCase()}: ${topPasses[0].name} at ${topPasses[0].aosNz} (peak ${topPasses[0].maxElDeg}°, ${topPasses[0].source})`
      : `No ${group.toUpperCase()} pass ≥10° in next 12h`;

    return {
      event: {
        tool: 'get_satellite_pass_and_weather',
        botLabel: 'Orbital & Space Weather',
        args: { satellite_group: group, latitude: lat, longitude: lon, include_space_weather: includeSpace },
        status: includeSpace && !swpc ? 'daemon_offline' : 'ok',
        summary: `${nextSummary} · ${
          swpc ? `SWPC Kp=${swpc.kpIndex} (${swpc.stormLevel})` : 'SWPC unreachable'
        }`,
      },
      data: {
        location: { lat, lon, label: Math.abs(lat - -37.2033) < 0.01 ? 'Pukekohe, NZ' : 'Custom' },
        satellite_group: group,
        closest_sat_summary: String(context.closestSatSummary || 'Unavailable'),
        active_sat_count: Number(context.activeSatCount || 0),
        next_passes: topPasses.map(({ aosMs: _ignore, ...rest }) => rest),
        space_weather: swpc || { status: 'unreachable', note: 'NOAA SWPC feed could not be reached right now.' },
      },
    };
  }

  if (toolName === 'check_starlink_telemetry') {
    const filter = ['full_status', 'obstructions', 'latency_snr', 'qos_state'].includes(String(rawArgs.metric_filter))
      ? String(rawArgs.metric_filter)
      : 'full_status';
    return {
      event: {
        tool: 'check_starlink_telemetry',
        botLabel: 'Dish Telemetry & QoS',
        args: { metric_filter: filter },
        status: 'daemon_offline',
        summary: `Local Starlink gRPC dish daemon (192.168.100.1:9200) unreachable from cloud; sharing dashboard latency (${context.latencyMs ?? '—'} ms).`,
      },
      data: {
        grpc_daemon: 'offline_in_cloud_preview',
        metric_filter: filter,
        dashboard_snapshot: {
          simulated_latency_ms: context.latencyMs ?? null,
          rain_fade_estimate_db: context.rainFadeDb ?? null,
          wind_gust_kmh: context.windGustKmh ?? null,
          active_clients: context.activeClients ?? 0,
        },
        troubleshooting: [
          'Verify dish gRPC bridge reaches 192.168.100.1:9200 on the local router LAN.',
          'Check Starlink app for obstructions or thermal throttling during high winds.',
          'Confirm CAKE SQM and UDP 500/4500 VoWiFi prioritization remain enabled.',
        ],
      },
    };
  }

  if (toolName === 'send_voucher_dispatch') {
    const channel = String(rawArgs.channel || '').toLowerCase() === 'email' ? 'email' : 'sms';
    const recipient = String(rawArgs.recipient || '').trim();
    const code = String(rawArgs.code || '').trim().toUpperCase();
    const duration = String(rawArgs.duration || '24 Hours').trim();
    const note = String(rawArgs.note || '').trim();

    if (!recipient || !code) {
      return {
        event: {
          tool: 'send_voucher_dispatch',
          botLabel: 'SMS & Email Dispatcher',
          args: { channel, recipient: recipient || '(missing)', code: code || '(missing)' },
          status: 'requires_info',
          summary: `Provide both a ${channel === 'email' ? 'valid email address' : 'NZ/international phone number'} and a voucher code to dispatch.`,
        },
        data: { ok: false, error: 'Missing recipient or voucher code.' },
      };
    }

    if (channel === 'email') {
      const emailOut = await performEmailDispatch({ rawEmail: recipient, code, duration, note });
      if (!emailOut.ok) {
        return {
          event: {
            tool: 'send_voucher_dispatch',
            botLabel: 'SMS & Email Dispatcher',
            args: { channel, recipient, code },
            status: 'requires_info',
            summary: emailOut.error,
          },
          data: { ok: false, error: emailOut.error },
        };
      }
      return {
        event: {
          tool: 'send_voucher_dispatch',
          botLabel: 'SMS & Email Dispatcher',
          args: { channel, recipient: emailOut.email, code, duration },
          status: emailOut.sent ? 'ok' : 'not_configured',
          summary: emailOut.sent
            ? `Email sent to ${emailOut.email} via Resend for voucher ${code}.`
            : `Email ready for ${emailOut.email} (native Mail link & formatted preview ready; add RESEND_API_KEY + EMAIL_FROM for direct send).`,
        },
        data: {
          ok: true,
          channel,
          recipient: emailOut.email,
          code,
          sent: emailOut.sent,
          mode: emailOut.mode,
          nativeLink: emailOut.nativeLink,
          preview: emailOut.preview,
        },
      };
    }

    const smsOut = await performSmsDispatch({ rawPhone: recipient, code, duration, note });
    if (!smsOut.ok) {
      return {
        event: {
          tool: 'send_voucher_dispatch',
          botLabel: 'SMS & Email Dispatcher',
          args: { channel, recipient, code },
          status: 'requires_info',
          summary: smsOut.error,
        },
        data: { ok: false, error: smsOut.error },
      };
    }
    return {
      event: {
        tool: 'send_voucher_dispatch',
        botLabel: 'SMS & Email Dispatcher',
        args: { channel, recipient: smsOut.normalizedPhone, code, duration },
        status: smsOut.sent ? 'ok' : 'not_configured',
        summary: smsOut.sent
          ? `SMS queued to ${smsOut.normalizedPhone} via webhook relay for voucher ${code}.`
          : `SMS ready for ${smsOut.normalizedPhone} (native sms: link & preview ready; optional SMS_WEBHOOK_URL for automated send).`,
      },
      data: {
        ok: true,
        channel,
        recipient: smsOut.normalizedPhone,
        code,
        sent: smsOut.sent,
        mode: smsOut.mode,
        nativeLink: smsOut.nativeLink,
        preview: smsOut.preview,
      },
    };
  }

  // broadcast_noaa_alert
  const alertType = ['fetch_latest_image', 'push_weather_warning', 'push_network_notice'].includes(String(rawArgs.alert_type))
    ? (String(rawArgs.alert_type) as 'fetch_latest_image' | 'push_weather_warning' | 'push_network_notice')
    : 'fetch_latest_image';
  const channel = (['captive_portal', 'telegram', 'all'].includes(String(rawArgs.channel))
    ? String(rawArgs.channel)
    : 'captive_portal') as 'captive_portal' | 'telegram' | 'all';
  const msg = String(rawArgs.message || '').trim().slice(0, 500);

  if (alertType === 'fetch_latest_image') {
    return {
      event: {
        tool: 'broadcast_noaa_alert',
        botLabel: 'NOAA Image & Broadcast',
        args: { alert_type: alertType },
        status: 'not_configured',
        summary: 'No local SDR/SatDump decoder image feed attached yet; RainViewer live radar is active on the map.',
      },
      data: {
        decoder_status: 'offline_no_local_sdr',
        alternative: 'Use the live RainViewer NZ radar overlay in the Satellites tab for real-time precipitation.',
      },
    };
  }

  const noticeText = msg || `SkyLink ${alertType === 'push_weather_warning' ? 'Weather Advisory' : 'Network Notice'} for ${String(context.stationName || 'Pukekohe')}.`;
  const delivery = await dispatchExternalBroadcast(noticeText, channel);
  const externalPending =
    (channel === 'telegram' && delivery.telegram !== 'sent') ||
    (channel === 'all' && delivery.telegram === 'not_configured' && delivery.discord === 'not_configured');

  return {
    event: {
      tool: 'broadcast_noaa_alert',
      botLabel: 'NOAA Image & Broadcast',
      args: { alert_type: alertType, channel, message: noticeText },
      status: externalPending ? 'not_configured' : 'ok',
      summary: `Portal banner queued · Telegram: ${delivery.telegram} · Discord: ${delivery.discord}`,
    },
    data: { ok: true, alert_type: alertType, channel, message: noticeText, delivery },
    clientAction:
      channel === 'telegram'
        ? undefined
        : { type: 'broadcast_noaa_alert', alert_type: alertType, channel, message: noticeText },
  };
}

function getAiStatus() {
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 10);
  const groqConfigured = Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 10);
  const openaiModels = ['gpt-4o', 'gpt-4.1-mini', 'gpt-4o-mini'];
  const groqModels = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
  return {
    openai: {
      configured: openaiConfigured,
      model: openaiModels[0],
      models: openaiModels,
      strength: 'Deep multi-tool reasoning, QoS tuning & billing orchestration',
    },
    groq: {
      configured: groqConfigured,
      model: groqModels[0],
      models: groqModels,
      strength: 'Sub-second triage, pass checks & rapid tool routing',
    },
    hybridActive: openaiConfigured || groqConfigured,
  };
}

type ChatTurn = { role: 'user' | 'assistant'; content: string };

function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ChatTurn[] = [];
  for (const item of raw.slice(-10)) {
    if (!item || typeof item !== 'object') continue;
    const roleRaw = (item as { role?: unknown }).role;
    const contentRaw = (item as { content?: unknown }).content;
    if ((roleRaw !== 'user' && roleRaw !== 'assistant') || typeof contentRaw !== 'string') continue;
    const content = contentRaw.trim().slice(0, 900);
    if (content) turns.push({ role: roleRaw, content });
  }
  return turns;
}

async function runOpenAiCompatibleWithTools(
  url: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  history: ChatTurn[],
  userPrompt: string,
  context: Record<string, unknown>
): Promise<{ reply: string; toolEvents: ToolExecutionOutput['event'][]; clientAction?: Record<string, unknown> }> {
  const baseMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemPrompt },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: userPrompt },
  ];

  const firstRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 650,
      tools: ORCHESTRATOR_TOOLS,
      tool_choice: 'auto',
      messages: baseMessages,
    }),
    signal: AbortSignal.timeout(16000),
  });
  if (!firstRes.ok) throw new Error(`Provider HTTP ${firstRes.status}`);

  const firstJson = (await firstRes.json()) as {
    choices?: Array<{
      message?: {
        role?: string;
        content?: string | null;
        tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
      };
    }>;
  };
  const msg = firstJson.choices?.[0]?.message;
  if (!msg) throw new Error('Empty model response');

  const toolCalls = msg.tool_calls || [];
  if (toolCalls.length === 0) {
    return { reply: (msg.content || '').trim() || 'No actionable reply returned.', toolEvents: [] };
  }

  const toolEvents: ToolExecutionOutput['event'][] = [];
  let clientAction: Record<string, unknown> | undefined;
  const toolMessages: Array<{ role: 'tool'; tool_call_id: string; content: string }> = [];

  for (const tc of toolCalls.slice(0, 5)) {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
    } catch {
      parsedArgs = {};
    }
    const exec = await executeOrchestratorTool(tc.function.name, parsedArgs, context);
    toolEvents.push(exec.event);
    if (exec.clientAction) clientAction = exec.clientAction;
    toolMessages.push({
      role: 'tool',
      tool_call_id: tc.id,
      content: JSON.stringify(exec.data),
    });
  }

  const secondRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 550,
      messages: [
        ...baseMessages,
        msg,
        ...toolMessages,
      ],
    }),
    signal: AbortSignal.timeout(16000),
  });
  if (!secondRes.ok) {
    return {
      reply: toolEvents.map((t) => `${t.botLabel}: ${t.summary}`).join('\n'),
      toolEvents,
      clientAction,
    };
  }
  const secondJson = (await secondRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const finalText = secondJson.choices?.[0]?.message?.content?.trim();
  return {
    reply: finalText || toolEvents.map((t) => `${t.botLabel}: ${t.summary}`).join('\n'),
    toolEvents,
    clientAction,
  };
}

app.get('/api/ai/status', (_req: Request, res: Response) => {
  res.json(getAiStatus());
});

app.post('/api/ai/hybrid', async (req: Request, res: Response) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  if (!prompt || prompt.length > 1400) {
    res.status(400).json({ error: 'Prompt must contain between 1 and 1400 characters.' });
    return;
  }

  const ip = req.ip || 'local';
  const now = Date.now();
  // Bound the in-memory limiter so a stream of distinct IPs cannot grow it indefinitely.
  if (aiRateLimit.size > 10_000) {
    for (const [key, value] of aiRateLimit) {
      if (now - value.windowStart > 60_000 || aiRateLimit.size > 9_000) aiRateLimit.delete(key);
      if (aiRateLimit.size <= 9_000) break;
    }
  }
  const bucket = aiRateLimit.get(ip);
  if (!bucket || now - bucket.windowStart > 60_000) {
    aiRateLimit.set(ip, { windowStart: now, count: 1 });
  } else if (bucket.count >= 25) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a minute before sending more prompts.' });
    return;
  } else {
    bucket.count += 1;
  }

  const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : 'auto';
  const role = ALLOWED_ROLES.has(requestedRole) ? requestedRole : 'auto';
  const requestedProfile = typeof req.body?.modelProfile === 'string' ? req.body.modelProfile.trim().toLowerCase() : 'hybrid';
  const modelProfile = ALLOWED_PROFILES.has(requestedProfile) ? requestedProfile : 'hybrid';
  const history = sanitizeHistory(req.body?.history);
  const context =
    req.body?.context && typeof req.body.context === 'object' && !Array.isArray(req.body.context)
      ? (req.body.context as Record<string, unknown>)
      : {};

  if (!prompt) {
    res.status(400).json({ error: 'Prompt is required.' });
    return;
  }

  const status = getAiStatus();
  const startedAt = Date.now();

  const isFastTriagePrompt =
    role === 'triage' ||
    (role === 'auto' && /alert|triage|log|quick|status|proximity|pass|now|summary|brief|kp|sms|email/i.test(prompt));

  type Candidate = { provider: 'openai' | 'groq'; model: string; url: string; apiKey: string };
  const candidates: Candidate[] = [];

  if (modelProfile !== 'local-tools') {
    const groqList: Candidate[] = status.groq.configured
      ? status.groq.models.map((m) => ({
          provider: 'groq' as const,
          model: m,
          url: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: process.env.GROQ_API_KEY!.trim(),
        }))
      : [];
    const openaiList: Candidate[] = status.openai.configured
      ? status.openai.models.map((m) => ({
          provider: 'openai' as const,
          model: m,
          url: 'https://api.openai.com/v1/chat/completions',
          apiKey: process.env.OPENAI_API_KEY!.trim(),
        }))
      : [];

    if (modelProfile === 'groq-fast') {
      candidates.push(...groqList, ...openaiList);
    } else if (modelProfile === 'openai-deep') {
      candidates.push(...openaiList, ...groqList);
    } else if (isFastTriagePrompt) {
      candidates.push(...groqList, ...openaiList);
    } else {
      candidates.push(...openaiList, ...groqList);
    }
  }

  const sanitizedContext = JSON.stringify(context).slice(0, 4000);
  const fullSystemPrompt = [
    ORCHESTRATOR_SYSTEM_PROMPT,
    `Active Routing Lane: ${role.toUpperCase()}`,
    `Active Model Profile: ${modelProfile.toUpperCase()}`,
    'Live Dashboard Context JSON:',
    sanitizedContext,
  ].join('\n');

  for (const cand of candidates) {
    try {
      const result = await runOpenAiCompatibleWithTools(
        cand.url,
        cand.apiKey,
        cand.model,
        fullSystemPrompt,
        history,
        prompt,
        context
      );
      res.json({
        ...result,
        provider: cand.provider,
        model: cand.model,
        modelProfile,
        role,
        latencyMs: Date.now() - startedAt,
        mode: 'live',
      });
      return;
    } catch {
      // Automatically fail over to next model/provider
    }
  }

  // Deterministic Multi-Intent 5-Bot Orchestrator fallback (orchestrator-router-v2)
  const lower = prompt.toLowerCase();
  const macMatch = prompt.match(/([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}/);
  const refMatch = prompt.match(/\b(PP-[A-Z0-9]+|I-[A-Z0-9]{8,24}|NZ-[A-Z0-9\-]+|CAMP-[A-Z0-9\-]+|WK-[A-Z0-9\-]+|CAFE-[A-Z0-9\-]+)\b/i);
  const emailMatch = prompt.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}/);
  const phoneMatch = prompt.match(/(?:\+?64|0)[2-9](?:[\s\-]?\d){6,9}/);

  const execs: ToolExecutionOutput[] = [];

  if (/\b(sms|text|email|mail|dispatch)\b/.test(lower) && (refMatch || emailMatch || phoneMatch || /\bvoucher\b/.test(lower))) {
    const channel = emailMatch || (/\b(email|mail)\b/.test(lower) && !/\b(sms|text)\b/.test(lower)) ? 'email' : 'sms';
    execs.push(
      await executeOrchestratorTool(
        'send_voucher_dispatch',
        {
          channel,
          recipient: channel === 'email' ? (emailMatch ? emailMatch[0] : '') : (phoneMatch ? phoneMatch[0] : ''),
          code: refMatch ? refMatch[0].toUpperCase() : '',
          duration: /\b(week|7d)\b/i.test(lower) ? '7 Days' : /\b2h\b/i.test(lower) ? '2 Hours' : '24 Hours',
        },
        context
      )
    );
  }

  if (/\b(mac|voucher|paypal|balance|unlock|revoke|access|billing|subscription)\b/.test(lower) || Boolean(macMatch)) {
    const shouldRunConcierge =
      Boolean(macMatch) || /\b(mac|balance|unlock|revoke|verify|paypal|billing|subscription)\b/.test(lower);
    if (shouldRunConcierge) {
      const action = /\b(revoke|kick|block)\b/.test(lower)
        ? 'revoke_mac'
        : /\b(unlock|grant|allow|activate)\b/.test(lower)
          ? 'unlock_mac'
          : /\b(verify|paypal|voucher|subscription)\b/.test(lower)
            ? 'verify_payment'
            : 'check_balance';
      execs.push(
        await executeOrchestratorTool(
          'manage_hotspot_access',
          {
            action,
            mac_address: macMatch ? macMatch[0] : '',
            payment_reference: refMatch ? refMatch[0] : '',
            duration_minutes: /\b(week|7d)\b/i.test(lower) ? 10080 : /\b2h\b/i.test(lower) ? 120 : 1440,
          },
          context
        )
      );
    }
  }

  if (/\b(slow|drop|ping|spik|latency|obstruction|snr|dish|grpc|qos|vowifi|throttle)\b/.test(lower) || /spik/.test(lower)) {
    const metric = /obstruction/.test(lower)
      ? 'obstructions'
      : /snr|latency|ping|spik/.test(lower)
        ? 'latency_snr'
        : /qos|throttle|vowifi/.test(lower)
          ? 'qos_state'
          : 'full_status';
    execs.push(
      await executeOrchestratorTool('check_starlink_telemetry', { metric_filter: metric }, context)
    );
  }

  if (/\b(noaa|pass|passes|orbit|satellite|kp|swpc|solar|geomagnetic|ephemeris)\b/.test(lower) || execs.length === 0) {
    const group =
      /\bnoaa\b/.test(lower) && !/\bstarlink\b/.test(lower)
        ? 'noaa'
        : /\bstarlink\b/.test(lower) && !/\bnoaa\b/.test(lower)
          ? 'starlink'
          : 'all';
    execs.push(
      await executeOrchestratorTool(
        'get_satellite_pass_and_weather',
        { satellite_group: group, latitude: -37.2033, longitude: 174.9036, include_space_weather: true },
        context
      )
    );
  }

  if (/\b(broadcast|telegram|discord|image|warning|notice|push)\b/.test(lower)) {
    const alertType = /\b(image|apt|decoded|photo)\b/.test(lower)
      ? 'fetch_latest_image'
      : /\b(warning|storm|severe|weather)\b/.test(lower)
        ? 'push_weather_warning'
        : 'push_network_notice';
    const channel =
      /\btelegram\b/.test(lower) && !/\b(all|portal)\b/.test(lower)
        ? 'telegram'
        : /\b(all|discord)\b/.test(lower)
          ? 'all'
          : 'captive_portal';
    const cleanMsg = prompt.replace(/^(broadcast|push|send)\s*/i, '').trim();
    execs.push(
      await executeOrchestratorTool(
        'broadcast_noaa_alert',
        { alert_type: alertType, channel, message: cleanMsg },
        context
      )
    );
  }

  const sections: string[] = [];
  let clientAction: Record<string, unknown> | undefined;
  for (const ex of execs) {
    if (ex.clientAction && !clientAction) clientAction = ex.clientAction;
    const block = [`[${ex.event.botLabel}]`, ex.event.summary];
    if (ex.event.tool === 'check_starlink_telemetry') {
      block.push(
        '• Local dish gRPC daemon (192.168.100.1:9200) is unreachable from this cloud environment, so live obstruction/SNR spike history cannot be read.',
        '• Common causes: brief LEO satellite handover, rain fade, or local obstruction.',
        '• Quick checks: verify dish power/LAN bridge, check Starlink app for obstructions, and keep CAKE SQM + UDP 500/4500 enabled.'
      );
    } else if (ex.event.tool === 'manage_hotspot_access' && ex.event.status === 'requires_info') {
      block.push('Please include both a device MAC address (e.g. AA:BB:CC:DD:EE:FF) and a PayPal ID or voucher code to proceed.');
    } else if (ex.event.tool === 'get_satellite_pass_and_weather') {
      const passes = (ex.data.next_passes as Array<{ name: string; source: string; aosNz: string; peakNz: string; maxElDeg: number; downlink: string }>) || [];
      if (passes.length > 0) {
        block.push(
          ...passes.map(
            (p) => `• ${p.name} [${p.source}]: ${p.aosNz} (peak ${p.maxElDeg}° at ${p.peakNz})`
          )
        );
      }
      const sw = ex.data.space_weather as SpaceWeatherCacheData | { status: string };
      if ('kpIndex' in sw) {
        block.push(`• SWPC Kp-Index: ${sw.kpIndex} (${sw.stormLevel})${sw.alertActive ? ' — Geomagnetic alert!' : ''}`);
      } else {
        block.push('• NOAA SWPC live Kp-index daemon is temporarily unreachable.');
      }
    } else if (ex.event.tool === 'broadcast_noaa_alert' && ex.event.status === 'not_configured') {
      block.push('Add TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID or DISCORD_WEBHOOK_URL in server secrets for external alerts.');
    } else if (ex.event.tool === 'send_voucher_dispatch') {
      if (typeof ex.data.nativeLink === 'string') {
        block.push(`• Open the Vouchers → QR / SMS / Email modal for one-tap device dispatch or copy fallback.`);
      }
    }
    sections.push(block.join('\n'));
  }

  res.json({
    reply: sections.join('\n\n'),
    provider: 'local',
    model: 'orchestrator-router-v2',
    modelProfile,
    role,
    latencyMs: Date.now() - startedAt,
    mode: 'local-heuristic',
    toolEvents: execs.map((e) => e.event),
    clientAction,
  });
});

// ---------------- Documentation Bundle, Notion & Basecamp Sync ----------------
const DOC_FILES = {
  readme: {
    id: 'readme' as const,
    relPath: 'README.md',
    filename: 'SKYLINK_README.md',
    label: 'Project README',
    format: 'Markdown',
    mime: 'text/markdown; charset=utf-8',
  },
  manual: {
    id: 'manual' as const,
    relPath: 'MANUAL.md',
    filename: 'SKYLINK_OPERATIONS_MANUAL.md',
    label: 'Operations Manual',
    format: 'Markdown',
    mime: 'text/markdown; charset=utf-8',
  },
  notion: {
    id: 'notion' as const,
    relPath: path.join('docs', 'NOTION_IMPORT.md'),
    filename: 'SKYLINK_NOTION_IMPORT.md',
    label: 'Notion Import Package',
    format: 'Markdown',
    mime: 'text/markdown; charset=utf-8',
  },
  basecamp: {
    id: 'basecamp' as const,
    relPath: path.join('docs', 'BASECAMP_IMPORT.md'),
    filename: 'SKYLINK_BASECAMP_IMPORT.md',
    label: 'Basecamp Doc & Message',
    format: 'Markdown',
    mime: 'text/markdown; charset=utf-8',
  },
};

function getDocsSyncConfig() {
  const notionApiKey = (process.env.NOTION_API_KEY || '').trim();
  const notionParentPageId = (process.env.NOTION_PARENT_PAGE_ID || '').trim();
  const basecampToken = (process.env.BASECAMP_ACCESS_TOKEN || '').trim();
  const basecampAccountId = (process.env.BASECAMP_ACCOUNT_ID || '').trim();
  const basecampProjectId = (process.env.BASECAMP_PROJECT_ID || '').trim();
  const basecampUserAgent =
    (process.env.BASECAMP_USER_AGENT || '').trim() || 'SkyLink Command (docs-sync@localhost)';

  return {
    notionApiKey,
    notionParentPageId,
    notionConfigured: Boolean(notionApiKey),
    notionParentConfigured: Boolean(notionParentPageId),
    basecampToken,
    basecampAccountId,
    basecampProjectId,
    basecampUserAgent,
    basecampConfigured: Boolean(basecampToken && basecampAccountId && basecampProjectId),
  };
}

function readDocFileContent(docId: keyof typeof DOC_FILES): { content: string; exists: boolean; bytes: number } {
  const spec = DOC_FILES[docId];
  const fullPath = path.resolve(__dirname, spec.relPath);
  try {
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      return { content, exists: true, bytes: Buffer.byteLength(content, 'utf8') };
    }
  } catch {
    // ignore read error
  }
  return { content: '', exists: false, bytes: 0 };
}

function markdownToSimpleHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  let inCode = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const raw of lines) {
    if (raw.trim().startsWith('```')) {
      closeList();
      if (inCode) {
        out.push('</pre>');
        inCode = false;
      } else {
        out.push('<pre><code>');
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      out.push(escapeHtml(raw) + '\n');
      continue;
    }
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      out.push(`<h3>${escapeHtml(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      closeList();
      out.push(`<h2>${escapeHtml(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      closeList();
      out.push(`<h1>${escapeHtml(line.slice(2))}</h1>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${escapeHtml(line.slice(2))}</li>`);
    } else if (line.startsWith('---')) {
      closeList();
      out.push('<hr>');
    } else {
      closeList();
      out.push(`<p>${escapeHtml(line)}</p>`);
    }
  }
  closeList();
  if (inCode) out.push('</pre>');
  return out.join('\n');
}

function markdownToNotionBlocks(md: string): Array<Record<string, unknown>> {
  const lines = md.split(/\r?\n/);
  const blocks: Array<Record<string, unknown>> = [];

  for (const raw of lines) {
    if (blocks.length >= 95) break;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const text = trimmed.slice(0, 1800);
    if (trimmed.startsWith('### ')) {
      blocks.push({
        object: 'block',
        type: 'heading_3',
        heading_3: { rich_text: [{ type: 'text', text: { content: text.slice(4) } }] },
      });
    } else if (trimmed.startsWith('## ')) {
      blocks.push({
        object: 'block',
        type: 'heading_2',
        heading_2: { rich_text: [{ type: 'text', text: { content: text.slice(3) } }] },
      });
    } else if (trimmed.startsWith('# ')) {
      blocks.push({
        object: 'block',
        type: 'heading_1',
        heading_1: { rich_text: [{ type: 'text', text: { content: text.slice(2) } }] },
      });
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      blocks.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: { rich_text: [{ type: 'text', text: { content: text.slice(2) } }] },
      });
    } else if (trimmed.startsWith('---')) {
      blocks.push({ object: 'block', type: 'divider', divider: {} });
    } else {
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: { rich_text: [{ type: 'text', text: { content: text } }] },
      });
    }
  }
  return blocks;
}

app.get('/api/docs/status', (_req: Request, res: Response) => {
  const cfg = getDocsSyncConfig();
  const filesAvailable = (Object.keys(DOC_FILES) as Array<keyof typeof DOC_FILES>).map((key) => {
    const meta = DOC_FILES[key];
    const file = readDocFileContent(key);
    return {
      id: meta.id,
      filename: meta.filename,
      label: meta.label,
      format: meta.format,
      exists: file.exists,
      bytes: file.bytes,
    };
  });

  res.json({
    notionConfigured: cfg.notionConfigured,
    notionParentConfigured: cfg.notionParentConfigured,
    basecampConfigured: cfg.basecampConfigured,
    filesAvailable,
  });
});

app.get('/api/docs/bundle', requireAdmin, (req: Request, res: Response) => {
  const idRaw = String(req.query.id || 'manual').toLowerCase();
  const format = String(req.query.format || 'md').toLowerCase();
  const download = String(req.query.download || '') === '1';

  const id = (idRaw in DOC_FILES ? idRaw : 'manual') as keyof typeof DOC_FILES;
  const spec = DOC_FILES[id];
  const file = readDocFileContent(id);

  if (!file.exists) {
    res.status(404).json({ ok: false, error: `Document "${spec.relPath}" not found.` });
    return;
  }

  if (format === 'html') {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(
      spec.label
    )}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:860px;margin:40px auto;padding:0 24px;color:#0f172a;line-height:1.6}pre{background:#0f172a;color:#e2e8f0;padding:16px;border-radius:8px;overflow:auto}h1,h2,h3{margin-top:1.5em}hr{border:none;border-top:1px solid #cbd5e1;margin:2em 0}</style></head><body>${markdownToSimpleHtml(
      file.content
    )}</body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (download) {
      res.setHeader('Content-Disposition', `attachment; filename="${spec.filename.replace(/\.md$/i, '.html')}"`);
    }
    res.send(html);
    return;
  }

  res.setHeader('Content-Type', spec.mime);
  if (download) {
    res.setHeader('Content-Disposition', `attachment; filename="${spec.filename}"`);
  }
  res.send(file.content);
});

app.post('/api/docs/notion/sync', requireAdmin, async (req: Request, res: Response) => {
  const cfg = getDocsSyncConfig();
  const docIdRaw = String(req.body?.docId || 'notion').toLowerCase();
  const docId = (docIdRaw in DOC_FILES ? docIdRaw : 'notion') as keyof typeof DOC_FILES;
  const file = readDocFileContent(docId);

  if (!file.exists) {
    res.status(404).json({ ok: false, error: 'Documentation bundle not found on server.' });
    return;
  }

  if (!cfg.notionConfigured || !cfg.notionParentConfigured) {
    res.json({
      ok: true,
      synced: false,
      status: 'not_configured',
      downloadUrl: `/api/docs/bundle?id=notion&download=1`,
      reason:
        'Add NOTION_API_KEY and NOTION_PARENT_PAGE_ID in server secrets to push directly to Notion, or download SKYLINK_NOTION_IMPORT.md and import it in Notion (Settings → Import → Markdown).',
    });
    return;
  }

  try {
    const title = `SkyLink Command — ${DOC_FILES[docId].label} (${new Date().toISOString().slice(0, 10)})`;
    const notionRes = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.notionApiKey}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        parent: { page_id: cfg.notionParentPageId },
        properties: {
          title: {
            title: [{ type: 'text', text: { content: title } }],
          },
        },
        children: markdownToNotionBlocks(file.content),
      }),
      signal: AbortSignal.timeout(12000),
    });

    const data = (await notionRes.json().catch(() => ({}))) as { url?: string; message?: string };
    if (!notionRes.ok) {
      res.status(502).json({
        ok: false,
        synced: false,
        status: 'error',
        error: data.message || `Notion API returned HTTP ${notionRes.status}.`,
      });
      return;
    }

    res.json({
      ok: true,
      synced: true,
      status: 'synced',
      pageUrl: data.url || null,
      title,
    });
  } catch {
    res.status(502).json({
      ok: false,
      synced: false,
      status: 'error',
      error: 'Unable to reach Notion API.',
    });
  }
});

app.post('/api/docs/basecamp/sync', requireAdmin, async (req: Request, res: Response) => {
  const cfg = getDocsSyncConfig();
  const docIdRaw = String(req.body?.docId || 'basecamp').toLowerCase();
  const docId = (docIdRaw in DOC_FILES ? docIdRaw : 'basecamp') as keyof typeof DOC_FILES;
  const file = readDocFileContent(docId);

  if (!file.exists) {
    res.status(404).json({ ok: false, error: 'Documentation bundle not found on server.' });
    return;
  }

  if (!cfg.basecampConfigured) {
    res.json({
      ok: true,
      synced: false,
      status: 'not_configured',
      downloadUrl: `/api/docs/bundle?id=basecamp&format=html&download=1`,
      reason:
        'Add BASECAMP_ACCESS_TOKEN, BASECAMP_ACCOUNT_ID, and BASECAMP_PROJECT_ID in server secrets to post directly to Basecamp, or download the HTML export and paste it into a Basecamp Doc / Message Board.',
    });
    return;
  }

  try {
    const projectUrl = `https://3.basecampapi.com/${encodeURIComponent(
      cfg.basecampAccountId
    )}/projects/${encodeURIComponent(cfg.basecampProjectId)}.json`;
    const authHeaders = {
      Authorization: `Bearer ${cfg.basecampToken}`,
      'User-Agent': cfg.basecampUserAgent,
      'Content-Type': 'application/json',
    };

    const projectRes = await fetch(projectUrl, { headers: authHeaders, signal: AbortSignal.timeout(9000) });
    if (!projectRes.ok) {
      res.status(502).json({
        ok: false,
        synced: false,
        status: 'error',
        error: `Basecamp project lookup returned HTTP ${projectRes.status}.`,
      });
      return;
    }

    const project = (await projectRes.json()) as {
      dock?: Array<{ name?: string; id?: number; url?: string }>;
    };
    const board = project.dock?.find((tool) => tool.name === 'message_board');
    if (!board?.id) {
      res.status(502).json({
        ok: false,
        synced: false,
        status: 'error',
        error: 'Message Board tool is not enabled on the configured Basecamp project.',
      });
      return;
    }

    const subject = `SkyLink Command — ${DOC_FILES[docId].label} (${new Date().toISOString().slice(0, 10)})`;
    const msgUrl = `https://3.basecampapi.com/${encodeURIComponent(
      cfg.basecampAccountId
    )}/buckets/${encodeURIComponent(cfg.basecampProjectId)}/message_boards/${board.id}/messages.json`;
    const msgRes = await fetch(msgUrl, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        subject,
        content: markdownToSimpleHtml(file.content),
        status: 'active',
      }),
      signal: AbortSignal.timeout(12000),
    });

    const msgData = (await msgRes.json().catch(() => ({}))) as { app_url?: string };
    if (!msgRes.ok) {
      res.status(502).json({
        ok: false,
        synced: false,
        status: 'error',
        error: `Basecamp message post returned HTTP ${msgRes.status}.`,
      });
      return;
    }

    res.json({
      ok: true,
      synced: true,
      status: 'synced',
      messageUrl: msgData.app_url || null,
      subject,
    });
  } catch {
    res.status(502).json({
      ok: false,
      synced: false,
      status: 'error',
      error: 'Unable to reach Basecamp API.',
    });
  }
});

// ---------------- Static / Vite Middleware ----------------
async function startServer() {
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkyLink Command server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
