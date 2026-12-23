import React, { useEffect, useMemo, useState } from 'react';
import * as topojson from 'topojson-client';
import land50m from 'world-atlas/land-50m.json';
import {
  Cloud,
  CloudRain,
  Eye,
  Gauge,
  Globe2,
  MapPin,
  Pause,
  Play,
  Radar,
  Repeat,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Thermometer,
  Wifi,
  Wind,
} from 'lucide-react';
import type {
  MapPalette,
  MapViewportMode,
  NvgConfig,
  NvgPhosphorColor,
  NzGridPayload,
  NzStation,
  OrbitalTrackPoint,
  RadarManifest,
  SatelliteLiveState,
  SatelliteTle,
  ThemeMode,
  WeatherOverlayMode,
} from '../types';
import { formatCoord } from '../utils/orbital';

const DEFAULT_NVG_CONFIG: NvgConfig = {
  phosphor: 'green',
  brightness: 112,
  scanlineIntensity: 42,
  vignette: true,
};

const NVG_PHOSPHOR_META: Record<
  NvgPhosphorColor,
  {
    label: string;
    primary: string;
    secondary: string;
    bright: string;
    muted: string;
    border: string;
    bgDark: string;
    bgMid: string;
    scanRgb: string;
    matrix: string;
  }
> = {
  green: {
    label: 'P43 Green',
    primary: '#39FF14',
    secondary: '#4ADE80',
    bright: '#A7F3D0',
    muted: '#1E5623',
    border: '#2E7D32',
    bgDark: '#010602',
    bgMid: '#041807',
    scanRgb: '34, 197, 94',
    matrix: '0.15 0.55 0.15 0 0  0.45 1.35 0.25 0 0  0.05 0.25 0.05 0 0  0 0 0 1.15 0',
  },
  amber: {
    label: 'P12 Amber',
    primary: '#FFB000',
    secondary: '#FBBF24',
    bright: '#FDE68A',
    muted: '#6B4208',
    border: '#A16207',
    bgDark: '#090500',
    bgMid: '#1C1102',
    scanRgb: '245, 158, 11',
    matrix: '0.65 1.15 0.20 0 0  0.38 0.78 0.12 0 0  0.02 0.08 0.02 0 0  0 0 0 1.15 0',
  },
  white: {
    label: 'Gen-3 WP',
    primary: '#7DD3FC',
    secondary: '#BAE6FD',
    bright: '#F0F9FF',
    muted: '#1E4660',
    border: '#0284C7',
    bgDark: '#02060B',
    bgMid: '#081826',
    scanRgb: '125, 211, 252',
    matrix: '0.32 0.62 0.22 0 0  0.38 0.75 0.30 0 0  0.45 0.88 0.42 0 0  0 0 0 1.15 0',
  },
};

const MAP_W = 900;
const MAP_H = 520;

const VIEWPORTS: Record<
  MapViewportMode,
  { lonMin: number; lonMax: number; latMax: number; latMin: number; label: string; radarZoom: number }
> = {
  regional: { lonMin: 115, lonMax: 225, latMax: -10, latMin: -66, label: 'South Pacific', radarZoom: 3 },
  nz: { lonMin: 162, lonMax: 184, latMax: -32.8, latMin: -48.6, label: 'New Zealand', radarZoom: 5 },
};

function unwrapLon(lon: number): number {
  return lon < 0 ? lon + 360 : lon;
}

function wrapToStandardLon(unwrapped: number): number {
  return unwrapped > 180 ? unwrapped - 360 : unwrapped;
}

// Convert Web Mercator tile x/y/z into exact WGS84 lat/lon bounding box
function tileBounds(z: number, x: number, y: number) {
  const n = Math.pow(2, z);
  const lonLeft = (x / n) * 360 - 180;
  const lonRight = ((x + 1) / n) * 360 - 180;
  const latTop = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const latBottom = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return { lonLeft, lonRight, latTop, latBottom };
}

function lonToTileX(lon: number, z: number): number {
  const n = Math.pow(2, z);
  return Math.floor((((lon + 180) % 360 + 360) % 360) / 360 * n);
}

function latToTileY(lat: number, z: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const n = Math.pow(2, z);
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
}

// Precompute world coastlines once offline from world-atlas/land-50m.json
interface PolyRing {
  points: Array<[number, number]>;
}
const WORLD_RINGS: PolyRing[] = (() => {
  const geo = topojson.feature(
    land50m as unknown as Parameters<typeof topojson.feature>[0],
    (land50m as unknown as { objects: { land: Parameters<typeof topojson.feature>[1] } }).objects.land
  ) as unknown as {
    features?: Array<{ geometry: { type: string; coordinates: unknown } }>;
    geometry?: { type: string; coordinates: unknown };
  };
  const features = geo.features || (geo.geometry ? [{ geometry: geo.geometry }] : []);
  const out: PolyRing[] = [];
  const keepRing = (ring: number[][]) => {
    // Only keep rings that touch the South Pacific / Oceania sector (fast rendering!)
    let touches = false;
    for (let i = 0; i < ring.length; i += 2) {
      const [lon, lat] = ring[i];
      const ulon = unwrapLon(lon);
      if (ulon >= 100 && ulon <= 240 && lat <= 5 && lat >= -75) {
        touches = true;
        break;
      }
    }
    if (!touches) return;
    out.push({ points: ring.map(([lon, lat]) => [lat, lon]) });
  };
  for (const f of features) {
    if (f.geometry.type === 'Polygon') {
      (f.geometry.coordinates as number[][][]).forEach(keepRing);
    } else if (f.geometry.type === 'MultiPolygon') {
      (f.geometry.coordinates as number[][][][]).forEach((rings) => rings.forEach(keepRing));
    }
  }
  return out;
})();

export const SAT_COLORS: Record<string, string> = {
  'starlink-423': '#38BDF8',
  'starlink-1008': '#06B6D4',
  'starlink-3219': '#60A5FA',
  'noaa-19': '#10B981',
  'noaa-20': '#F59E0B',
  'noaa-21': '#A78BFA',
};

export function shortSatLabel(sat: SatelliteTle): string {
  if (sat.shortLabel) return sat.shortLabel;
  if (sat.id === 'starlink-423') return 'SL-423';
  return sat.name.slice(0, 10);
}

function tempToColor(tempC: number, isNvg: boolean): string {
  if (isNvg) {
    if (tempC <= 8) return '#22C55E';
    if (tempC <= 13) return '#4ADE80';
    if (tempC <= 18) return '#A3E635';
    if (tempC <= 23) return '#FACC15';
    return '#FEF08A';
  }
  if (tempC <= 8) return '#38BDF8';
  if (tempC <= 13) return '#2DD4BF';
  if (tempC <= 18) return '#84CC16';
  if (tempC <= 23) return '#F59E0B';
  return '#F43F5E';
}

function pressureToColor(hpa: number, isNvg: boolean): string {
  if (isNvg) {
    if (hpa < 1004) return '#FACC15';
    if (hpa < 1012) return '#A3E635';
    if (hpa < 1020) return '#4ADE80';
    return '#22C55E';
  }
  if (hpa < 1004) return '#F43F5E';
  if (hpa < 1012) return '#F59E0B';
  if (hpa < 1020) return '#0EA5E9';
  return '#10B981';
}

export function NzOrbitalMap({
  satellites,
  liveStates,
  groundTracks,
  selectedId,
  onSelect,
  station,
  showAllTracks,
  nzGrid,
  radarManifest,
  theme = 'dark',
  palette = 'standard',
  onTogglePalette,
  nvgConfig,
  onChangeNvgConfig,
  alertRangeKm = 300,
  alertSatIds,
  initialViewport = 'nz',
  initialOverlay = 'radar',
  compact = false,
}: {
  satellites: SatelliteTle[];
  liveStates: Record<string, SatelliteLiveState>;
  groundTracks: Record<string, OrbitalTrackPoint[][]>;
  selectedId: string;
  onSelect: (id: string) => void;
  station: NzStation;
  showAllTracks: boolean;
  nzGrid?: NzGridPayload | null;
  radarManifest?: RadarManifest | null;
  theme?: ThemeMode;
  palette?: MapPalette;
  onTogglePalette?: () => void;
  nvgConfig?: NvgConfig;
  onChangeNvgConfig?: (next: NvgConfig) => void;
  alertRangeKm?: number;
  alertSatIds?: Set<string>;
  initialViewport?: MapViewportMode;
  initialOverlay?: WeatherOverlayMode;
  compact?: boolean;
}) {
  const [viewport, setViewport] = useState<MapViewportMode>(initialViewport);
  const [overlay, setOverlay] = useState<WeatherOverlayMode>(initialOverlay);
  const [hourIndex, setHourIndex] = useState<number>(0);
  const [radarIndex, setRadarIndex] = useState<number>(0);
  const [isPlayingForecast, setIsPlayingForecast] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const [loopPlayback, setLoopPlayback] = useState<boolean>(true);
  const [radarOpacity, setRadarOpacity] = useState<number>(0.82);
  const [activeZoneId, setActiveZoneId] = useState<string>('lodge');
  const [cursorCoord, setCursorCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [showNvgPanel, setShowNvgPanel] = useState<boolean>(false);
  const [localNvgConfig, setLocalNvgConfig] = useState<NvgConfig>(DEFAULT_NVG_CONFIG);

  const activeNvg = nvgConfig || localNvgConfig;
  const updateNvg = (patch: Partial<NvgConfig>) => {
    const next = { ...activeNvg, ...patch };
    if (onChangeNvgConfig) onChangeNvgConfig(next);
    else setLocalNvgConfig(next);
  };
  const phosphor = NVG_PHOSPHOR_META[activeNvg.phosphor];

  const bounds = VIEWPORTS[viewport];
  const isNvg = palette === 'nightvision';
  const isDark = theme === 'dark' || isNvg;

  const getSatColor = (sat: SatelliteTle): string => {
    if (isNvg) {
      if (alertSatIds?.has(sat.id)) return '#FACC15';
      return sat.group === 'noaa' ? phosphor.bright : phosphor.primary;
    }
    return SAT_COLORS[sat.id] || (sat.group === 'noaa' ? '#10B981' : '#38BDF8');
  };

  // Default radar slider to latest past frame
  useEffect(() => {
    if (radarManifest && radarManifest.frames.length > 0) {
      setRadarIndex(Math.min(radarManifest.frames.length - 1, Math.max(0, radarManifest.frames.length - 4)));
    }
  }, [radarManifest]);

  // Auto-play forecast or radar scrubber with speed & loop support
  useEffect(() => {
    if (!isPlayingForecast) return;
    const baseMs = overlay === 'radar' ? 750 : 850;
    const intervalMs = Math.max(180, Math.round(baseMs / playbackSpeed));
    if (overlay === 'radar' && radarManifest && radarManifest.frames.length > 0) {
      const len = radarManifest.frames.length;
      const id = setInterval(() => {
        setRadarIndex((prev) => {
          if (prev + 1 >= len) {
            if (loopPlayback) return 0;
            setIsPlayingForecast(false);
            return prev;
          }
          return prev + 1;
        });
      }, intervalMs);
      return () => clearInterval(id);
    }
    if (nzGrid && nzGrid.hours.length > 0) {
      const len = nzGrid.hours.length;
      const id = setInterval(() => {
        setHourIndex((prev) => {
          if (prev + 1 >= len) {
            if (loopPlayback) return 0;
            setIsPlayingForecast(false);
            return prev;
          }
          return prev + 1;
        });
      }, intervalMs);
      return () => clearInterval(id);
    }
  }, [isPlayingForecast, overlay, nzGrid, radarManifest, playbackSpeed, loopPlayback]);

  const project = (lat: number, lon: number): { x: number; y: number } => {
    const ulon = unwrapLon(lon);
    const x = ((ulon - bounds.lonMin) / (bounds.lonMax - bounds.lonMin)) * MAP_W;
    const y = ((bounds.latMax - lat) / (bounds.latMax - bounds.latMin)) * MAP_H;
    return { x, y };
  };

  // Precompute visible land paths for current viewport
  const landPaths = useMemo(() => {
    const paths: string[] = [];
    for (const ring of WORLD_RINGS) {
      let cur: string[] = [];
      let prevUlon: number | null = null;
      let anyInside = false;
      for (const [lat, lon] of ring.points) {
        const ulon = unwrapLon(lon);
        if (ulon >= bounds.lonMin - 4 && ulon <= bounds.lonMax + 4 && lat <= bounds.latMax + 4 && lat >= bounds.latMin - 4) {
          anyInside = true;
        }
        if (prevUlon !== null && Math.abs(ulon - prevUlon) > 160) {
          if (cur.length > 2) paths.push(cur.join(' ') + ' Z');
          cur = [];
        }
        prevUlon = ulon;
        const p = project(lat, lon);
        cur.push(`${cur.length === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
      }
      if (anyInside && cur.length > 2) {
        paths.push(cur.join(' ') + ' Z');
      }
    }
    return paths;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewport]);

  // Compute RainViewer tile overlay list for active viewport
  const radarTiles = useMemo(() => {
    if (overlay !== 'radar' || !radarManifest || !radarManifest.frames.length) return [];
    const frame = radarManifest.frames[Math.min(radarIndex, radarManifest.frames.length - 1)];
    if (!frame) return [];
    const z = bounds.radarZoom;
    const n = Math.pow(2, z);
    const yMin = Math.max(0, latToTileY(bounds.latMax, z));
    const yMax = Math.min(n - 1, latToTileY(bounds.latMin, z));

    const xCols: number[] = [];
    const startX = lonToTileX(wrapToStandardLon(bounds.lonMin), z);
    const endX = lonToTileX(wrapToStandardLon(bounds.lonMax), z);
    let cx = startX;
    for (let guard = 0; guard < n && guard < 12; guard++) {
      xCols.push(cx);
      if (cx === endX) break;
      cx = (cx + 1) % n;
    }

    const tiles: Array<{ key: string; url: string; x: number; y: number; w: number; h: number }> = [];
    for (const tx of xCols) {
      for (let ty = yMin; ty <= yMax; ty++) {
        const tb = tileBounds(z, tx, ty);
        const tl = project(tb.latTop, tb.lonLeft);
        const br = project(tb.latBottom, tb.lonRight);
        // Handle antimeridian wrap on left/right edges
        let dx = br.x - tl.x;
        let sx = tl.x;
        if (dx < 0) {
          dx = MAP_W / ((bounds.lonMax - bounds.lonMin) / (360 / n));
        }
        if (sx + dx < 0) sx += (360 / (bounds.lonMax - bounds.lonMin)) * MAP_W;
        if (sx > MAP_W || sx + dx < 0) continue;
        tiles.push({
          key: `${frame.time}-${z}-${tx}-${ty}`,
          url: `/api/radar/tile/${frame.time}/${z}/${tx}/${ty}`,
          x: sx,
          y: tl.y,
          w: dx + 0.5,
          h: br.y - tl.y + 0.5,
        });
      }
    }
    return tiles;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay, radarManifest, radarIndex, viewport]);

  const buildFootprintPath = (latDeg: number, lonDeg: number, radiusKm: number): string => {
    const earthR = 6371.0;
    const angDist = Math.min(radiusKm / earthR, Math.PI / 2.2);
    const lat1 = (latDeg * Math.PI) / 180;
    const lon1 = (lonDeg * Math.PI) / 180;
    const segments: Array<Array<{ x: number; y: number }>> = [];
    let current: Array<{ x: number; y: number }> = [];
    let prevUlon: number | null = null;
    for (let brngDeg = 0; brngDeg <= 360; brngDeg += 8) {
      const brng = (brngDeg * Math.PI) / 180;
      const lat2 = Math.asin(
        Math.sin(lat1) * Math.cos(angDist) +
          Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
      );
      const lon2 =
        lon1 +
        Math.atan2(
          Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
          Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
        );
      const pLat = (lat2 * 180) / Math.PI;
      const pLon = (((lon2 * 180) / Math.PI + 540) % 360) - 180;
      const ulon = unwrapLon(pLon);
      if (prevUlon !== null && Math.abs(ulon - prevUlon) > 120) {
        if (current.length > 1) segments.push(current);
        current = [];
      }
      prevUlon = ulon;
      current.push(project(pLat, pLon));
    }
    if (current.length > 1) segments.push(current);
    return segments
      .map((seg) => seg.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '))
      .join(' ');
  };

  const stationPt = useMemo(
    () => project(station.lat, station.lon),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [station, viewport]
  );

  const graticuleLons =
    viewport === 'nz' ? [165, 170, 175, 180] : [120, 135, 150, 165, 180, 195, 210];
  const graticuleLats =
    viewport === 'nz' ? [-35, -38, -41, -44, -47] : [-15, -25, -35, -45, -55, -65];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const ulon = bounds.lonMin + rx * (bounds.lonMax - bounds.lonMin);
    const lat = bounds.latMax - ry * (bounds.latMax - bounds.latMin);
    if (lat >= bounds.latMin && lat <= bounds.latMax) {
      setCursorCoord({ lat, lon: wrapToStandardLon(ulon) });
    }
  };

  const activeTimeLabel =
    overlay === 'radar' && radarManifest?.frames?.[radarIndex]
      ? new Date(radarManifest.frames[radarIndex].time * 1000).toLocaleTimeString('en-NZ', {
          timeZone: 'Pacific/Auckland',
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
        }) + ' NZ Radar'
      : nzGrid?.hours?.[hourIndex]
        ? `${nzGrid.hours[hourIndex]} NZ${hourIndex === 0 ? ' (Now)' : ` (+${hourIndex}h)`}`
        : 'Live';

  const overlayButtons: Array<{
    id: WeatherOverlayMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'radar', label: 'Radar', icon: Radar },
    { id: 'heatmap', label: 'Wi-Fi Heat', icon: Wifi },
    { id: 'cloud', label: 'Cloud', icon: Cloud },
    { id: 'rain', label: 'Rain', icon: CloudRain },
    { id: 'wind', label: 'Wind', icon: Wind },
    { id: 'temp', label: 'Temp', icon: Thermometer },
    { id: 'pressure', label: 'Pressure', icon: Gauge },
    { id: 'none', label: 'Off', icon: Globe2 },
  ];

  const wifiZones = useMemo(
    () => [
      {
        id: 'lodge',
        name: 'AP-Main (U6+ Lodge)',
        rssi: -44,
        quality: 'Excellent',
        snr: 46,
        clients: 3,
        dx: 0,
        dy: 0,
        radius: viewport === 'nz' ? 54 : 30,
        note: 'Core indoor 5 GHz coverage · ideal for VoWiFi & 4K.',
      },
      {
        id: 'north',
        name: 'AP-Campground North (U6 Mesh)',
        rssi: -56,
        quality: 'Strong',
        snr: 34,
        clients: 2,
        dx: viewport === 'nz' ? 42 : 20,
        dy: viewport === 'nz' ? -30 : -15,
        radius: viewport === 'nz' ? 48 : 26,
        note: 'Powered tent & cabin sites · clean mesh backhaul.',
      },
      {
        id: 'west',
        name: 'Campervan Loop West',
        rssi: -68,
        quality: 'Fair',
        snr: 22,
        clients: 1,
        dx: viewport === 'nz' ? -52 : -26,
        dy: viewport === 'nz' ? 22 : 12,
        radius: viewport === 'nz' ? 44 : 24,
        note: 'Moderate tree attenuation · 2.4 GHz fallback active.',
      },
      {
        id: 'shore',
        name: 'Waterfront / Far Bays',
        rssi: -82,
        quality: 'Drop-Off Risk',
        snr: 11,
        clients: 0,
        dx: viewport === 'nz' ? 78 : 38,
        dy: viewport === 'nz' ? 46 : 24,
        radius: viewport === 'nz' ? 42 : 22,
        note: 'Fringe signal zone · consider adding an outdoor directional AP.',
      },
    ],
    [viewport]
  );

  const selectedWifiZone = wifiZones.find((z) => z.id === activeZoneId) || wifiZones[0];

  const zoneColor = (rssi: number) => {
    if (isNvg) {
      if (rssi >= -50) return '#39FF14';
      if (rssi >= -62) return '#4ADE80';
      if (rssi >= -72) return '#FACC15';
      return '#F97316';
    }
    if (rssi >= -50) return '#10B981';
    if (rssi >= -62) return '#84CC16';
    if (rssi >= -72) return '#F59E0B';
    return '#F43F5E';
  };

  const scrubberMax =
    overlay === 'radar'
      ? Math.max(0, (radarManifest?.frames.length || 1) - 1)
      : Math.max(0, (nzGrid?.hours.length || 1) - 1);
  const scrubberVal = overlay === 'radar' ? radarIndex : hourIndex;

  return (
    <div
      className={`relative overflow-hidden rounded-xl border ${
        isNvg
          ? 'border-[#2E7D32] bg-[#010802] shadow-[0_0_0_1px_rgba(57,255,20,0.12)]'
          : 'border-slate-200 bg-slate-50 dark:border-slate-800/90 dark:bg-[#05080E]'
      }`}
    >
      {/* Control Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 text-xs ${
          isNvg
            ? 'border-[#1E5623] bg-[#031105]'
            : 'border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#0A0F1A]'
        }`}
      >
        <div
          className={`flex flex-wrap items-center gap-1 rounded-lg border p-0.5 ${
            isNvg
              ? 'border-[#1E5623] bg-[#010802]'
              : 'border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-[#06090F]'
          }`}
        >
          {overlayButtons.map((btn) => {
            const Icon = btn.icon;
            const active = overlay === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => {
                  setOverlay(btn.id);
                  setIsPlayingForecast(false);
                }}
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? isNvg
                      ? 'bg-[#39FF14]/25 text-[#86EFAC]'
                      : 'bg-sky-500 text-slate-950 dark:bg-sky-500/20 dark:text-sky-300'
                    : isNvg
                      ? 'text-[#4ADE80]/70 hover:text-[#86EFAC]'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onTogglePalette && (
            <>
              <button
                type="button"
                onClick={onTogglePalette}
                title="Toggle military night-vision tactical palette"
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isNvg
                    ? 'border-[#39FF14] bg-[#39FF14]/20 text-[#86EFAC]'
                    : 'border-slate-200 bg-slate-100 text-slate-600 hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-300 dark:hover:text-emerald-400'
                }`}
                style={
                  isNvg
                    ? {
                        borderColor: phosphor.primary,
                        backgroundColor: `rgba(${phosphor.scanRgb}, 0.18)`,
                        color: phosphor.bright,
                      }
                    : undefined
                }
              >
                <Eye className="h-3 w-3" />
                {isNvg ? `NVG · ${phosphor.label}` : 'NVG'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isNvg) onTogglePalette();
                  setShowNvgPanel((v) => !v);
                }}
                title="Customize NVG phosphor color, brightness, and scanline intensity"
                aria-label="NVG phosphor filter settings"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                  showNvgPanel && isNvg
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                    : isNvg
                      ? 'border-[#1E5623] bg-[#010802] text-[#4ADE80] hover:border-[#39FF14]'
                      : 'border-slate-200 bg-slate-100 text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-300'
                }`}
                style={
                  isNvg
                    ? { borderColor: showNvgPanel ? phosphor.primary : phosphor.muted, color: phosphor.secondary }
                    : undefined
                }
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Filter</span>
              </button>
            </>
          )}

          <div
            className={`flex items-center gap-1 rounded-lg border p-0.5 ${
              isNvg
                ? 'border-[#1E5623] bg-[#010802]'
                : 'border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-[#06090F]'
            }`}
          >
            <button
              type="button"
              onClick={() => setViewport('nz')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                viewport === 'nz'
                  ? isNvg
                    ? 'bg-[#144319] text-[#86EFAC]'
                    : 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : isNvg
                    ? 'text-[#4ADE80]/70 hover:text-[#86EFAC]'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <MapPin className="h-3 w-3" />
              NZ Focus
            </button>
            <button
              type="button"
              onClick={() => setViewport('regional')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                viewport === 'regional'
                  ? isNvg
                    ? 'bg-[#144319] text-[#86EFAC]'
                    : 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : isNvg
                    ? 'text-[#4ADE80]/70 hover:text-[#86EFAC]'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Globe2 className="h-3 w-3" />
              Pacific
            </button>
          </div>
        </div>
      </div>

      {/* Satellite Filter Legend */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-1.5 text-[11px] ${
          isNvg
            ? 'border-[#163C1A] bg-[#020B03]'
            : 'border-slate-200 bg-slate-50 dark:border-slate-800/60 dark:bg-[#070B14]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          {satellites.map((sat) => {
            const color = getSatColor(sat);
            const isSelected = sat.id === selectedId;
            return (
              <button
                key={sat.id}
                type="button"
                onClick={() => onSelect(sat.id)}
                className={`flex items-center gap-1.5 font-mono transition-opacity whitespace-nowrap ${
                  isSelected
                    ? isNvg
                      ? 'font-semibold text-[#A7F3D0] opacity-100'
                      : 'font-semibold text-slate-900 opacity-100 dark:text-white'
                    : isNvg
                      ? 'text-[#4ADE80]/80 opacity-80 hover:opacity-100'
                      : 'text-slate-500 opacity-80 hover:opacity-100 dark:text-slate-400'
                }`}
              >
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                <span>{shortSatLabel(sat)}</span>
              </button>
            );
          })}
        </div>
        <div
          className={`font-mono text-[10px] tabular-nums ${
            isNvg ? 'text-[#4ADE80]' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {cursorCoord
            ? `${formatCoord(cursorCoord.lat, 'N', 'S')} · ${formatCoord(cursorCoord.lon, 'E', 'W')}`
            : `Base: ${station.name} · ${alertRangeKm} km alert ring`}
        </div>
      </div>

      {/* Dedicated NVG Phosphor Filter Controls */}
      {isNvg && showNvgPanel && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-3.5 py-2 text-[11px]"
          style={{
            backgroundColor: phosphor.bgDark,
            borderColor: phosphor.muted,
            color: phosphor.secondary,
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10px] uppercase tracking-wider opacity-80">Phosphor</span>
            {(['green', 'amber', 'white'] as NvgPhosphorColor[]).map((p) => {
              const meta = NVG_PHOSPHOR_META[p];
              const active = activeNvg.phosphor === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => updateNvg({ phosphor: p })}
                  className="flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors"
                  style={{
                    borderColor: active ? meta.primary : phosphor.muted,
                    backgroundColor: active ? `rgba(${meta.scanRgb}, 0.22)` : 'transparent',
                    color: active ? meta.bright : meta.secondary,
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.primary }} />
                  {meta.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-[10px]">
            <label className="flex items-center gap-1.5">
              <span>Bright {activeNvg.brightness}%</span>
              <input
                type="range"
                min={70}
                max={160}
                step={2}
                value={activeNvg.brightness}
                onChange={(e) => updateNvg({ brightness: Number(e.target.value) })}
                aria-label="NVG phosphor brightness"
                className="w-20"
                style={{ accentColor: phosphor.primary }}
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span>Scan {activeNvg.scanlineIntensity}%</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={activeNvg.scanlineIntensity}
                onChange={(e) => updateNvg({ scanlineIntensity: Number(e.target.value) })}
                aria-label="NVG scanline intensity"
                className="w-20"
                style={{ accentColor: phosphor.primary }}
              />
            </label>
            <button
              type="button"
              onClick={() => updateNvg({ vignette: !activeNvg.vignette })}
              className="rounded border px-2 py-0.5 text-[10px]"
              style={{
                borderColor: activeNvg.vignette ? phosphor.primary : phosphor.muted,
                color: activeNvg.vignette ? phosphor.bright : phosphor.secondary,
              }}
            >
              Vignette {activeNvg.vignette ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => updateNvg(DEFAULT_NVG_CONFIG)}
              className="text-[10px] underline opacity-80 hover:opacity-100"
            >
              Reset
            </button>
          </div>
        </div>
      )}

      <div className="relative overflow-hidden">
        {isNvg && activeNvg.scanlineIntensity > 0 && (
          <div
            className="pointer-events-none absolute inset-0 z-10"
            aria-hidden="true"
            style={{
              backgroundImage: `repeating-linear-gradient(0deg, rgba(${phosphor.scanRgb}, ${(
                (activeNvg.scanlineIntensity / 100) *
                0.24
              ).toFixed(3)}) 0px, rgba(${phosphor.scanRgb}, ${(
                (activeNvg.scanlineIntensity / 100) *
                0.24
              ).toFixed(3)}) 1px, transparent 1px, transparent 3px)`,
            }}
          />
        )}
        {isNvg && activeNvg.vignette && (
          <div
            className="pointer-events-none absolute inset-0 z-10"
            aria-hidden="true"
            style={{
              background: `radial-gradient(circle at center, transparent 58%, rgba(${phosphor.scanRgb}, 0.06) 80%, rgba(0, 0, 0, 0.55) 100%)`,
            }}
          />
        )}
        <svg
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          className={`block w-full cursor-crosshair select-none ${compact ? 'h-auto max-h-[420px]' : 'h-auto'}`}
          style={
            isNvg
              ? {
                  filter: `brightness(${(activeNvg.brightness / 100).toFixed(2)}) contrast(${(
                    1 +
                    (activeNvg.brightness - 100) * 0.0025
                  ).toFixed(2)})`,
                }
              : undefined
          }
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setCursorCoord(null)}
          role="img"
          aria-label="Live satellite orbital ground tracks, radar tiles, and New Zealand weather forecast overlay map"
        >
          <defs>
            <radialGradient id="oceanGradDark" cx="50%" cy="52%" r="65%">
              <stop offset="0%" stopColor="#0C1C30" />
              <stop offset="100%" stopColor="#05080E" />
            </radialGradient>
            <radialGradient id="oceanGradLight" cx="50%" cy="52%" r="65%">
              <stop offset="0%" stopColor="#DCEBFA" />
              <stop offset="100%" stopColor="#C4DDF4" />
            </radialGradient>
            <radialGradient id="oceanGradNvg" cx="50%" cy="52%" r="68%">
              <stop offset="0%" stopColor={phosphor.bgMid} />
              <stop offset="100%" stopColor={phosphor.bgDark} />
            </radialGradient>
            <filter id="weatherBlurV3" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation={viewport === 'nz' ? 18 : 10} />
            </filter>
            {/* High-contrast military NVG phosphor radar filter */}
            <filter id="nvgRadarMatrix" colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values={phosphor.matrix} />
            </filter>
          </defs>

          <rect
            x={0}
            y={0}
            width={MAP_W}
            height={MAP_H}
            fill={isNvg ? 'url(#oceanGradNvg)' : isDark ? 'url(#oceanGradDark)' : 'url(#oceanGradLight)'}
          />

        {/* Graticule Lines */}
        <g>
          {graticuleLons.map((ulon) => {
            const x = ((ulon - bounds.lonMin) / (bounds.lonMax - bounds.lonMin)) * MAP_W;
            const labelLon = wrapToStandardLon(ulon);
            const label =
              Math.abs(labelLon) === 180
                ? '180°'
                : labelLon > 0
                  ? `${labelLon}°E`
                  : `${Math.abs(labelLon)}°W`;
            return (
              <g key={`lon-${ulon}`}>
                <line
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={MAP_H}
                  stroke={
                    isNvg
                      ? ulon === 180
                        ? '#2E7D32'
                        : '#123A17'
                      : isDark
                        ? ulon === 180
                          ? '#334155'
                          : '#1E293B'
                        : ulon === 180
                          ? '#94A3B8'
                          : '#CBD5E1'
                  }
                  strokeWidth={ulon === 180 ? 1 : 0.6}
                  strokeDasharray={ulon === 180 ? '4 4' : undefined}
                />
                <text
                  x={x + 4}
                  y={MAP_H - 8}
                  fill={isNvg ? '#4ADE80' : isDark ? '#475569' : '#64748B'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}
          {graticuleLats.map((lat) => {
            const y = ((bounds.latMax - lat) / (bounds.latMax - bounds.latMin)) * MAP_H;
            return (
              <g key={`lat-${lat}`}>
                <line
                  x1={0}
                  y1={y}
                  x2={MAP_W}
                  y2={y}
                  stroke={isNvg ? phosphor.muted : isDark ? '#1E293B' : '#CBD5E1'}
                  strokeWidth={0.6}
                />
                <text
                  x={8}
                  y={y - 4}
                  fill={isNvg ? phosphor.secondary : isDark ? '#475569' : '#64748B'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {Math.abs(lat)}°S
                </text>
              </g>
            );
          })}
        </g>

        {/* Cartographically Exact Landmasses (world-atlas 50m) */}
        <g
          fill={isNvg ? phosphor.bgMid : isDark ? '#18283D' : '#EEF3EE'}
          stroke={isNvg ? phosphor.secondary : isDark ? '#476E9A' : '#64748B'}
          strokeWidth={viewport === 'nz' ? (isNvg ? 1.35 : 1.1) : 0.85}
        >
          {landPaths.map((d, idx) => (
            <path key={`land-${idx}`} d={d} />
          ))}
        </g>

        {/* Live RainViewer Precipitation Radar Tiles */}
        {overlay === 'radar' && radarTiles.length > 0 && (
          <g
            opacity={isNvg ? Math.min(1, radarOpacity + 0.08) : radarOpacity}
            filter={isNvg ? 'url(#nvgRadarMatrix)' : undefined}
            pointerEvents="none"
          >
            {radarTiles.map((tile) => (
              <image
                key={tile.key}
                href={tile.url}
                x={tile.x}
                y={tile.y}
                width={tile.w}
                height={tile.h}
                preserveAspectRatio="none"
              />
            ))}
          </g>
        )}

        {/* Campground Wi-Fi Signal Strength Heatmap Overlay */}
        {overlay === 'heatmap' && (
          <g transform={`translate(${stationPt.x}, ${stationPt.y})`}>
            {/* Coverage perimeter backdrop */}
            <circle
              r={viewport === 'nz' ? 145 : 80}
              fill={isNvg ? '#041E08' : isDark ? '#081526' : '#E2E8F0'}
              fillOpacity={0.55}
              stroke={isNvg ? '#39FF14' : '#38BDF8'}
              strokeWidth={0.9}
              strokeDasharray="4 4"
              strokeOpacity={0.55}
            />
            {wifiZones.map((zone) => {
              const color = zoneColor(zone.rssi);
              const selected = zone.id === activeZoneId;
              return (
                <g
                  key={zone.id}
                  transform={`translate(${zone.dx}, ${zone.dy})`}
                  className="cursor-pointer"
                  onMouseEnter={() => setActiveZoneId(zone.id)}
                  onClick={() => setActiveZoneId(zone.id)}
                >
                  <circle r={zone.radius} fill={color} fillOpacity={0.18} />
                  <circle r={zone.radius * 0.68} fill={color} fillOpacity={0.28} />
                  <circle
                    r={zone.radius * 0.34}
                    fill={color}
                    fillOpacity={selected ? 0.65 : 0.45}
                    stroke={selected ? (isNvg ? '#FEF08A' : '#FFFFFF') : color}
                    strokeWidth={selected ? 1.5 : 0.8}
                  />
                  <rect
                    x={-26}
                    y={-zone.radius * 0.34 - 16}
                    width={52}
                    height={13}
                    rx={3}
                    fill={isNvg ? '#010802' : isDark ? '#05080F' : '#FFFFFF'}
                    fillOpacity={0.92}
                    stroke={color}
                    strokeWidth={0.7}
                  />
                  <text
                    x={0}
                    y={-zone.radius * 0.34 - 6.5}
                    textAnchor="middle"
                    fill={color}
                    fontSize="8.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {zone.rssi} dBm
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Open-Meteo 12-Station Forecast Overlay Layers */}
        {nzGrid && overlay !== 'none' && overlay !== 'radar' && overlay !== 'heatmap' && (
          <g>
            {(overlay === 'cloud' || overlay === 'rain' || overlay === 'temp') && (
              <g filter="url(#weatherBlurV3)" pointerEvents="none">
                {nzGrid.stations.map((st) => {
                  const frame = st.frames[hourIndex] || st.frames[0];
                  if (!frame) return null;
                  const pt = project(st.lat, st.lon);
                  if (pt.x < -80 || pt.x > MAP_W + 80 || pt.y < -80 || pt.y > MAP_H + 80) return null;
                  if (overlay === 'cloud') {
                    const opacity = Math.min(0.7, (frame.cloudPct / 100) * 0.7);
                    const radius = viewport === 'nz' ? 38 + (frame.cloudPct / 100) * 32 : 16 + (frame.cloudPct / 100) * 14;
                    return (
                      <circle
                        key={`cl-${st.id}`}
                        cx={pt.x}
                        cy={pt.y}
                        r={radius}
                        fill={isNvg ? '#4ADE80' : isDark ? '#CBD5E1' : '#64748B'}
                        fillOpacity={isNvg ? opacity * 0.65 : opacity}
                      />
                    );
                  }
                  if (overlay === 'rain') {
                    const intensity = Math.max(frame.rainProb / 100, Math.min(1, frame.precipMm / 4));
                    if (intensity < 0.08) return null;
                    const radius = viewport === 'nz' ? 32 + intensity * 38 : 14 + intensity * 16;
                    const color = isNvg
                      ? frame.precipMm >= 2
                        ? '#FACC15'
                        : '#39FF14'
                      : frame.precipMm >= 2
                        ? '#818CF8'
                        : frame.precipMm > 0.2
                          ? '#0EA5E9'
                          : '#38BDF8';
                    return <circle key={`rn-${st.id}`} cx={pt.x} cy={pt.y} r={radius} fill={color} fillOpacity={0.22 + intensity * 0.48} />;
                  }
                  return <circle key={`tp-${st.id}`} cx={pt.x} cy={pt.y} r={viewport === 'nz' ? 46 : 20} fill={tempToColor(frame.tempC, isNvg)} fillOpacity={0.32} />;
                })}
              </g>
            )}

            <g pointerEvents="none">
              {nzGrid.stations.map((st, idx) => {
                if (
                  viewport === 'regional' &&
                  !['auckland', 'wellington', 'christchurch', 'invercargill'].includes(st.id)
                ) {
                  return null;
                }
                const frame = st.frames[hourIndex] || st.frames[0];
                if (!frame) return null;
                const pt = project(st.lat, st.lon);
                if (pt.x < 10 || pt.x > MAP_W - 10 || pt.y < 10 || pt.y > MAP_H - 10) return null;

                let readout = '';
                let accent = isNvg ? '#86EFAC' : isDark ? '#E2E8F0' : '#0F172A';
                if (overlay === 'cloud') {
                  readout = `${frame.cloudPct}%`;
                } else if (overlay === 'rain') {
                  readout = frame.precipMm > 0 ? `${frame.precipMm.toFixed(1)}mm` : `${frame.rainProb}%`;
                  accent = isNvg
                    ? frame.precipMm > 0
                      ? '#FACC15'
                      : '#86EFAC'
                    : frame.precipMm > 0
                      ? '#38BDF8'
                      : isDark
                        ? '#CBD5E1'
                        : '#334155';
                } else if (overlay === 'wind') {
                  readout = `${Math.round(frame.windKmh)}`;
                  accent = isNvg
                    ? frame.windKmh >= 35
                      ? '#FACC15'
                      : '#4ADE80'
                    : frame.windKmh >= 35
                      ? '#F59E0B'
                      : '#0EA5E9';
                } else if (overlay === 'temp') {
                  readout = `${Math.round(frame.tempC)}°`;
                  accent = tempToColor(frame.tempC, isNvg);
                } else if (overlay === 'pressure') {
                  readout = `${Math.round(frame.pressureHpa)}`;
                  accent = pressureToColor(frame.pressureHpa, isNvg);
                }

                const shiftX = ['nelson', 'hokitika', 'new-plymouth', 'queenstown'].includes(st.id) ? -28 : 12;
                const shiftY = st.id === 'wellington' ? 14 : st.id === 'auckland' ? -6 : 4;

                return (
                  <g key={`lbl-${st.id}-${idx}`} transform={`translate(${pt.x}, ${pt.y})`}>
                    {overlay === 'wind' ? (
                      <g transform={`rotate(${frame.windDirDeg + 180})`}>
                        <line x1={0} y1={11} x2={0} y2={-11} stroke={accent} strokeWidth={1.8} />
                        <polygon points="0,-14 -4,-7 4,-7" fill={accent} />
                      </g>
                    ) : (
                      <circle r={2.2} fill={accent} />
                    )}
                    <g transform={`translate(${shiftX}, ${shiftY})`}>
                      <rect
                        x={-3}
                        y={-10}
                        width={readout.length * 6.5 + 8}
                        height={14}
                        rx={3}
                        fill={isNvg ? '#020B03' : isDark ? '#05080F' : '#FFFFFF'}
                        fillOpacity={0.9}
                        stroke={isNvg ? '#1E5623' : 'none'}
                        strokeWidth={isNvg ? 0.6 : 0}
                      />
                      <text x={1} y={0.5} fill={accent} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                        {readout}
                      </text>
                      {viewport === 'nz' && (
                        <text x={1} y={11} fill={isNvg ? '#4ADE80' : isDark ? '#94A3B8' : '#334155'} fontSize="8.5" fontFamily="Plus Jakarta Sans, sans-serif">
                          {st.name}
                        </text>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          </g>
        )}

        {/* Proximity Alert Perimeter Ring (e.g. 300 km ground range) */}
        <path
          d={buildFootprintPath(station.lat, station.lon, alertRangeKm)}
          fill={isNvg ? phosphor.primary : '#F59E0B'}
          fillOpacity={isNvg ? 0.045 : 0.04}
          stroke={isNvg ? phosphor.primary : '#F59E0B'}
          strokeWidth={1.1}
          strokeDasharray="5 4"
          strokeOpacity={isNvg ? 0.75 : 0.55}
        />

        {/* Satellite Ground Tracks & Footprints */}
        {satellites.map((sat) => {
          const isSelected = sat.id === selectedId;
          if (!showAllTracks && !isSelected) return null;
          const color = getSatColor(sat);
          const segments = groundTracks[sat.id] || [];
          const state = liveStates[sat.id];

          return (
            <g key={`track-${sat.id}`}>
              {segments.map((seg, sIdx) => {
                const subPaths: string[] = [];
                let cur: string[] = [];
                let prevX: number | null = null;
                seg.forEach((pt) => {
                  const p = project(pt.lat, pt.lon);
                  if (prevX !== null && Math.abs(p.x - prevX) > 350) {
                    if (cur.length > 1) subPaths.push(cur.join(' '));
                    cur = [];
                  }
                  prevX = p.x;
                  cur.push(`${cur.length === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
                });
                if (cur.length > 1) subPaths.push(cur.join(' '));
                return subPaths.map((d, pIdx) => (
                  <path
                    key={`${sat.id}-${sIdx}-${pIdx}`}
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={isSelected ? 2.1 : 1.0}
                    strokeOpacity={isSelected ? 0.94 : 0.34}
                    strokeDasharray={isSelected ? undefined : '4 4'}
                  />
                ));
              })}

              {state?.valid && (isSelected || (showAllTracks && viewport === 'regional')) && (
                <path
                  d={buildFootprintPath(state.lat, state.lon, state.footprintRadiusKm)}
                  fill={color}
                  fillOpacity={isSelected ? 0.08 : 0.02}
                  stroke={color}
                  strokeWidth={isSelected ? 1.2 : 0.7}
                  strokeOpacity={isSelected ? 0.65 : 0.25}
                />
              )}
            </g>
          );
        })}

        {/* Sightline vector */}
        {(() => {
          const selSat = satellites.find((s) => s.id === selectedId);
          const selState = liveStates[selectedId];
          if (!selSat || !selState?.valid || !selState.isVisible) return null;
          const sp = project(selState.lat, selState.lon);
          if (sp.x < -30 || sp.x > MAP_W + 30 || sp.y < -30 || sp.y > MAP_H + 30) return null;
          const color = getSatColor(selSat);
          return (
            <line
              x1={stationPt.x}
              y1={stationPt.y}
              x2={sp.x}
              y2={sp.y}
              stroke={color}
              strokeWidth={1.3}
              strokeDasharray="3 3"
              strokeOpacity={0.9}
            />
          );
        })()}

        {/* Base Station Tactical Reticle */}
        <g transform={`translate(${stationPt.x}, ${stationPt.y})`}>
          {isNvg && (
            <>
              <line x1={-12} y1={0} x2={-5} y2={0} stroke={phosphor.primary} strokeWidth={1.1} />
              <line x1={5} y1={0} x2={12} y2={0} stroke={phosphor.primary} strokeWidth={1.1} />
              <line x1={0} y1={-12} x2={0} y2={-5} stroke={phosphor.primary} strokeWidth={1.1} />
              <line x1={0} y1={5} x2={0} y2={12} stroke={phosphor.primary} strokeWidth={1.1} />
            </>
          )}
          <circle
            r={7}
            fill={isNvg ? phosphor.primary : '#0EA5E9'}
            fillOpacity={0.22}
            stroke={isNvg ? phosphor.primary : '#0EA5E9'}
            strokeWidth={1.2}
          />
          <circle r={2.6} fill={isNvg ? phosphor.bright : isDark ? '#F8FAFC' : '#0F172A'} />
        </g>

        {/* Live Satellite Pins */}
        {satellites.map((sat) => {
          const state = liveStates[sat.id];
          if (!state?.valid) return null;
          const pt = project(state.lat, state.lon);
          if (pt.x < -10 || pt.x > MAP_W + 10 || pt.y < -10 || pt.y > MAP_H + 10) return null;
          const color = getSatColor(sat);
          const isSelected = sat.id === selectedId;
          const isAlert = alertSatIds?.has(sat.id);
          const label = shortSatLabel(sat);

          return (
            <g
              key={`pin-${sat.id}`}
              transform={`translate(${pt.x}, ${pt.y})`}
              className="cursor-pointer"
              onClick={() => onSelect(sat.id)}
            >
              {(isSelected || isAlert) && (
                <circle
                  r={isAlert ? 14 : 12}
                  fill="none"
                  stroke={isAlert ? '#FACC15' : color}
                  strokeWidth={isAlert ? 1.6 : 1.3}
                  strokeDasharray={isAlert ? '3 2' : undefined}
                  strokeOpacity={0.9}
                />
              )}
              <circle
                r={isSelected ? 5.5 : 4.2}
                fill={color}
                stroke={isNvg ? '#010802' : isDark ? '#05080E' : '#FFFFFF'}
                strokeWidth={1.5}
              />
              <rect
                x={9}
                y={-9}
                width={label.length * 6.5 + 10}
                height={16}
                rx={3}
                fill={isNvg ? '#020B03' : isDark ? '#060A13' : '#FFFFFF'}
                fillOpacity={0.92}
                stroke={isAlert ? '#FACC15' : isSelected ? color : isNvg ? '#1E5623' : isDark ? '#334155' : '#94A3B8'}
                strokeWidth={0.9}
              />
              <text
                x={14}
                y={2.5}
                fill={isNvg ? (isAlert ? '#FEF08A' : '#A7F3D0') : isSelected ? (isDark ? '#FFFFFF' : '#0F172A') : isDark ? '#CBD5E1' : '#334155'}
                fontSize="9.5"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      </div>

      {/* Heatmap Zone Inspector Bar */}
      {overlay === 'heatmap' && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-t px-3.5 py-2 text-[11px] ${
            isNvg
              ? 'border-[#1E5623] bg-[#020E04] text-[#86EFAC]'
              : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800/80 dark:bg-[#070B14] dark:text-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: zoneColor(selectedWifiZone.rssi) }}
            />
            <span className="font-semibold">{selectedWifiZone.name}</span>
            <span className="font-mono tabular-nums">
              {selectedWifiZone.rssi} dBm ({selectedWifiZone.quality}) · SNR {selectedWifiZone.snr} dB ·{' '}
              {selectedWifiZone.clients} clients
            </span>
            <span className="text-slate-500 dark:text-slate-400">· {selectedWifiZone.note}</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span className="text-emerald-500">-44 Good</span>
            <span className="text-lime-500">-56 OK</span>
            <span className="text-amber-500">-68 Fair</span>
            <span className="text-rose-500">-82 Drop</span>
          </div>
        </div>
      )}

      {/* Animated Radar / Forecast Playback Control Panel */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-t px-3.5 py-2.5 text-[11px] ${
          isNvg
            ? 'border-[#1E5623] bg-[#031105]'
            : 'border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#0A0F1A]'
        }`}
      >
        {overlay !== 'none' &&
        overlay !== 'heatmap' &&
        ((overlay === 'radar' && radarManifest?.frames?.length) ||
          (overlay !== 'radar' && nzGrid?.hours?.length)) ? (
          <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[240px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsPlayingForecast(false);
                  if (overlay === 'radar') {
                    const len = radarManifest?.frames.length || 1;
                    setRadarIndex((i) => (i - 1 + len) % len);
                  } else {
                    const len = nzGrid?.hours.length || 1;
                    setHourIndex((i) => (i - 1 + len) % len);
                  }
                }}
                aria-label="Step back one frame"
                className={`flex h-6 w-6 items-center justify-center rounded-md border ${
                  isNvg
                    ? 'border-[#2E7D32] bg-[#010802] text-[#4ADE80] hover:border-[#39FF14]'
                    : 'border-slate-300 bg-slate-50 text-slate-600 hover:border-sky-500/60 dark:border-slate-700 dark:bg-[#06090F] dark:text-slate-300'
                }`}
              >
                <SkipBack className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlayingForecast((p) => !p)}
                className={`flex h-6 w-7 shrink-0 items-center justify-center rounded-md border ${
                  isNvg
                    ? 'border-[#39FF14] bg-[#39FF14]/15 text-[#86EFAC]'
                    : 'border-sky-500/60 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                }`}
                aria-label={isPlayingForecast ? 'Pause playback' : 'Play loop'}
              >
                {isPlayingForecast ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlayingForecast(false);
                  if (overlay === 'radar') {
                    const len = radarManifest?.frames.length || 1;
                    setRadarIndex((i) => (i + 1) % len);
                  } else {
                    const len = nzGrid?.hours.length || 1;
                    setHourIndex((i) => (i + 1) % len);
                  }
                }}
                aria-label="Step forward one frame"
                className={`flex h-6 w-6 items-center justify-center rounded-md border ${
                  isNvg
                    ? 'border-[#2E7D32] bg-[#010802] text-[#4ADE80] hover:border-[#39FF14]'
                    : 'border-slate-300 bg-slate-50 text-slate-600 hover:border-sky-500/60 dark:border-slate-700 dark:bg-[#06090F] dark:text-slate-300'
                }`}
              >
                <SkipForward className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setLoopPlayback((l) => !l)}
                title={loopPlayback ? 'Loop enabled' : 'Play once'}
                aria-label="Toggle loop playback"
                className={`flex h-6 w-6 items-center justify-center rounded-md border ${
                  loopPlayback
                    ? isNvg
                      ? 'border-[#39FF14] bg-[#39FF14]/20 text-[#86EFAC]'
                      : 'border-sky-500/60 bg-sky-500/10 text-sky-600 dark:text-sky-300'
                    : isNvg
                      ? 'border-[#1E5623] bg-[#010802] text-[#4ADE80]/40'
                      : 'border-slate-300 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-[#06090F]'
                }`}
              >
                <Repeat className="h-3 w-3" />
              </button>
            </div>

            <input
              type="range"
              min={0}
              max={scrubberMax}
              value={scrubberVal}
              onChange={(e) => {
                setIsPlayingForecast(false);
                if (overlay === 'radar') setRadarIndex(Number(e.target.value));
                else setHourIndex(Number(e.target.value));
              }}
              aria-label={overlay === 'radar' ? 'Radar frame scrubber' : 'Forecast hour scrubber'}
              className={`min-w-[100px] flex-1 ${isNvg ? 'accent-[#39FF14]' : 'accent-sky-500'}`}
            />

            <div className="flex items-center gap-1 font-mono text-[10px]">
              {([0.5, 1, 2, 4] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setPlaybackSpeed(sp)}
                  className={`rounded px-1.5 py-0.5 transition-colors ${
                    playbackSpeed === sp
                      ? isNvg
                        ? 'bg-[#39FF14]/25 text-[#86EFAC]'
                        : 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                      : isNvg
                        ? 'text-[#4ADE80]/60 hover:text-[#86EFAC]'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>

            {overlay === 'radar' && (
              <label className="hidden items-center gap-1.5 font-mono text-[10px] text-slate-500 sm:flex dark:text-slate-400">
                <span>Opac</span>
                <input
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={radarOpacity}
                  onChange={(e) => setRadarOpacity(Number(e.target.value))}
                  aria-label="Radar opacity"
                  className={`w-14 ${isNvg ? 'accent-[#39FF14]' : 'accent-sky-500'}`}
                />
              </label>
            )}

            <span
              className={`shrink-0 text-right font-mono tabular-nums ${
                isNvg ? 'text-[#86EFAC]' : 'text-sky-600 dark:text-sky-300'
              }`}
            >
              {activeTimeLabel} · {scrubberVal + 1}/{scrubberMax + 1}
            </span>
          </div>
        ) : (
          <span className={isNvg ? 'text-[#4ADE80]' : 'text-slate-500 dark:text-slate-400'}>
            {overlay === 'radar'
              ? 'Loading live RainViewer radar frames…'
              : overlay === 'heatmap'
                ? `Simulated campground RF overlay centered on ${station.name}`
                : `${VIEWPORTS[viewport].label} sector · ${isNvg ? 'NVG phosphor palette' : 'Exact world-atlas coastlines'}`}
          </span>
        )}

        <span className={`font-mono tabular-nums whitespace-nowrap ${isNvg ? 'text-[#86EFAC]' : 'text-slate-500 dark:text-slate-400'}`}>
          {satellites.filter((s) => liveStates[s.id]?.isVisible).length}/{satellites.length} above {station.name} horizon
        </span>
      </div>
    </div>
  );
}
