import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudRain,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Gauge,
  Globe2,
  Layers,
  Map as MapIcon,
  MapPin,
  Orbit,
  Plus,
  Radio,
  RefreshCw,
  Sun,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AlertThresholds,
  GlobeViewMode,
  MapPalette,
  NvgConfig,
  NzGridPayload,
  NzStation,
  NzWeatherPayload,
  OrbitalTrackPoint,
  RadarManifest,
  SatelliteLiveState,
  SatelliteTle,
  ThemeMode,
} from '../types';
import { compassDirection, decodeWmoWeatherCode } from '../data/initialData';
import {
  computeDopplerShift,
  computeElevationCurve,
  formatCoord,
  getNominalFrequencyMhz,
  predictNextPasses,
} from '../utils/orbital';
import { EarthGlobe3D } from './EarthGlobe3D';
import { NzOrbitalMap, SAT_COLORS } from './NzOrbitalMap';
import { Orbital4DViewer } from './Orbital4DViewer';
import { PolarSkyPlot } from './PolarSkyPlot';
import { SatellitePassScheduleTable } from './SatellitePassScheduleTable';

export function SatelliteTelemetryView({
  satellites,
  liveStates,
  groundTracks,
  selectedSatId,
  onSelectSat,
  onOpenAddModal,
  onRemoveCustomSat,
  station,
  stations,
  onChangeStation,
  weather,
  nzGrid,
  radarManifest,
  alertThresholds,
  alertSatIds,
  onTestProximityAlert,
  theme,
  mapPalette,
  onToggleMapPalette,
  nvgConfig,
  onChangeNvgConfig,
  weatherLoading,
  weatherError,
  tleLoading,
  lastTleSync,
  onRefreshAll,
  onCopy,
  nowDate,
}: {
  satellites: SatelliteTle[];
  liveStates: Record<string, SatelliteLiveState>;
  groundTracks: Record<string, OrbitalTrackPoint[][]>;
  selectedSatId: string;
  onSelectSat: (id: string) => void;
  onOpenAddModal: () => void;
  onRemoveCustomSat: (id: string) => void;
  station: NzStation;
  stations: NzStation[];
  onChangeStation: (id: string) => void;
  weather: NzWeatherPayload | null;
  nzGrid: NzGridPayload | null;
  radarManifest: RadarManifest | null;
  alertThresholds: AlertThresholds;
  alertSatIds: Set<string>;
  onTestProximityAlert: () => void;
  theme: ThemeMode;
  mapPalette: MapPalette;
  onToggleMapPalette: () => void;
  nvgConfig?: NvgConfig;
  onChangeNvgConfig?: (next: NvgConfig) => void;
  weatherLoading: boolean;
  weatherError: string | null;
  tleLoading: boolean;
  lastTleSync: string | null;
  onRefreshAll: () => void;
  onCopy: (text: string, label: string) => void;
  nowDate: Date;
}) {
  const [showAllTracks, setShowAllTracks] = useState(true);
  const [viewMode, setViewMode] = useState<GlobeViewMode>('2d');

  const isDark = theme === 'dark';
  const chartTooltipStyle = {
    backgroundColor: isDark ? '#0A0F1A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#CBD5E1',
    color: isDark ? '#F1F5F9' : '#0F172A',
    borderRadius: '8px',
    fontSize: '12px',
    fontFamily: 'JetBrains Mono, monospace',
  };
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor = isDark ? '#64748B' : '#475569';

  const selectedSat = useMemo(
    () => satellites.find((s) => s.id === selectedSatId) || satellites[0],
    [satellites, selectedSatId]
  );
  const selectedState = selectedSat ? liveStates[selectedSat.id] : undefined;

  const doppler = useMemo(() => {
    if (!selectedSat || !selectedState?.valid) return null;
    const freqMhz = getNominalFrequencyMhz(selectedSat);
    return {
      freqMhz,
      ...computeDopplerShift(freqMhz, selectedState.rangeRateKmS),
    };
  }, [selectedSat, selectedState]);

  const minuteBucket = Math.floor(nowDate.getTime() / 60000);

  const elevationCurve = useMemo(() => {
    if (!selectedSat) return [];
    return computeElevationCurve(selectedSat, station, new Date(minuteBucket * 60000), 120, 2);
  }, [selectedSat, station, minuteBucket]);

  const upcomingPasses = useMemo(() => {
    if (!selectedSat) return [];
    return predictNextPasses(selectedSat, station, new Date(minuteBucket * 60000), 24, 5);
  }, [selectedSat, station, minuteBucket]);

  // All-NZ live Storm & Rain-Fade Watchlist
  const nzWatchlist = useMemo(() => {
    if (!nzGrid) return [];
    return nzGrid.stations
      .map((st) => {
        const f = st.frames[0];
        if (!f) return null;
        const rainComp = f.precipMm > 0 ? Math.min(9.5, 0.75 * Math.pow(f.precipMm, 0.88)) : 0;
        const cloudComp = (f.cloudPct / 100) * 0.45;
        const fadeDb = Number((0.15 + rainComp + cloudComp).toFixed(2));
        const alerts: string[] = [];
        if (fadeDb >= alertThresholds.rainFadeDb) alerts.push('Rain Fade');
        if (f.windKmh >= alertThresholds.windGustKmh * 0.75) alerts.push('High Wind');
        if (f.pressureHpa < 1004) alerts.push('Low Pressure');
        if (f.precipMm >= 1.0) alerts.push('Active Rain');
        return {
          id: st.id,
          name: st.name,
          region: st.region,
          tempC: f.tempC,
          precipMm: f.precipMm,
          rainProb: f.rainProb,
          cloudPct: f.cloudPct,
          windKmh: f.windKmh,
          windDirDeg: f.windDirDeg,
          pressureHpa: f.pressureHpa,
          fadeDb,
          alerts,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.fadeDb - a.fadeDb || b.windKmh - a.windKmh);
  }, [nzGrid, alertThresholds]);

  const currentWeatherInfo = weather ? decodeWmoWeatherCode(weather.current.weatherCode) : null;

  const formatNzTime = (d: Date) =>
    d.toLocaleTimeString('en-NZ', {
      timeZone: 'Pacific/Auckland',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800/80">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Satellite Telemetry &amp; Tracking
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Live CelesTrak orbital tracking, Doppler shift &amp; polar sky plot, RainViewer radar, and 12-station New Zealand storm watch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-[#0D131F]">
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                viewMode === '2d'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              2D Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                viewMode === '3d'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              3D Globe
            </button>
            <button
              type="button"
              onClick={() => setViewMode('4d')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                viewMode === '4d'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              4D Studio
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-800 dark:bg-[#0D131F]">
            <MapPin className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            <label htmlFor="nz-station-select" className="sr-only">
              Ground station
            </label>
            <select
              id="nz-station-select"
              value={station.id}
              onChange={(e) => onChangeStation(e.target.value)}
              className="bg-transparent text-xs font-medium text-slate-900 focus:outline-none dark:text-slate-100"
            >
              {stations.map((st) => (
                <option key={st.id} value={st.id} className="bg-white text-slate-900 dark:bg-[#0D131F] dark:text-slate-100">
                  {st.name} ({st.region})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onOpenAddModal}
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Satellite
          </button>

          {viewMode === '2d' && (
            <button
              type="button"
              onClick={() => setShowAllTracks((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0D131F] dark:text-slate-300 dark:hover:border-slate-700 whitespace-nowrap"
            >
              {showAllTracks ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {showAllTracks ? 'All Tracks' : 'Selected'}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMapPalette}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
              mapPalette === 'nightvision'
                ? 'border-[#39FF14] bg-[#041807] text-[#86EFAC]'
                : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-800 dark:bg-[#0D131F] dark:text-slate-300 dark:hover:text-emerald-400'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            {mapPalette === 'nightvision' ? 'NVG Palette ON' : 'NVG Palette'}
          </button>

          <button
            type="button"
            onClick={onTestProximityAlert}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 whitespace-nowrap"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Test Alert
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={tleLoading || weatherLoading}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${tleLoading || weatherLoading ? 'animate-spin' : ''}`} />
            Sync Feeds
          </button>
        </div>
      </div>

      {/* Live Proximity Rule Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800/90 dark:bg-[#0D131F]">
        <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
          <Radio className={`h-3.5 w-3.5 ${alertThresholds.satAlertsEnabled ? 'text-emerald-500' : 'text-slate-400'}`} />
          <span>
            Automated Proximity Alerts: <strong className="text-slate-900 dark:text-white">{alertThresholds.satAlertsEnabled ? 'Armed' : 'Paused'}</strong> · Triggers within{' '}
            <span className="font-mono text-amber-600 dark:text-amber-300">≤{alertThresholds.satRangeKm} km</span> ground range or{' '}
            <span className="font-mono text-amber-600 dark:text-amber-300">≥{alertThresholds.satElevationDeg}°</span> elevation over {station.name}
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
          {alertSatIds.size > 0
            ? `${alertSatIds.size} satellite(s) inside trigger zone`
            : 'Clear horizon perimeter'}
        </span>
      </div>

      {/* Constellation Metric Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {satellites.map((sat) => {
          const st = liveStates[sat.id];
          const isSelected = sat.id === selectedSatId;
          const accent = SAT_COLORS[sat.id] || (sat.group === 'noaa' ? '#10B981' : '#38BDF8');
          const inAlertZone = alertSatIds.has(sat.id);
          return (
            <div
              key={sat.id}
              className={`rounded-xl border p-4 transition-colors ${
                inAlertZone
                  ? 'border-amber-500/80 bg-amber-50/40 dark:bg-amber-950/20'
                  : isSelected
                    ? 'border-sky-500/70 bg-sky-50/40 dark:bg-[#101827]'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSat(sat.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{sat.name}</span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {sat.noradId}
                  </span>
                  {sat.isCustom && (
                    <button
                      type="button"
                      onClick={() => onRemoveCustomSat(sat.id)}
                      aria-label={`Remove ${sat.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <button type="button" onClick={() => onSelectSat(sat.id)} className="mt-1 block w-full text-left">
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {sat.group === 'starlink' ? 'Starlink LEO' : sat.group === 'noaa' ? 'Weather Sat' : 'Custom Track'} ·{' '}
                  <span
                    className={
                      sat.source === 'celestrak'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-300'
                    }
                  >
                    {sat.source === 'celestrak' ? 'Live CelesTrak' : sat.source === 'custom' ? 'Custom TLE' : 'Shell Ephemeris'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-200 pt-3 font-mono tabular-nums dark:border-slate-800/80">
                  <div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">ALT</div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {st?.valid ? `${Math.round(st.altKm)}km` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">VEL</div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {st?.valid ? `${st.velocityKmS.toFixed(2)}` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">EL</div>
                    <div className={`text-xs font-medium ${st?.isVisible ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                      {st?.valid ? `${st.elevationDeg.toFixed(1)}°` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">GND</div>
                    <div
                      className={`text-xs font-medium ${
                        st?.valid && st.groundDistanceKm <= alertThresholds.satRangeKm
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {st?.valid ? `${Math.round(st.groundDistanceKm)}` : '—'}
                    </div>
                  </div>
                </div>
              </button>
            </div>
          );
        })}
      </div>

      {/* Main Split Stage: 2D Tactical Radar Map / 3D Globe + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {viewMode === '4d' ? (
            <Orbital4DViewer
              station={station}
              satelliteName={selectedSat?.name || 'STARLINK-NZ'}
              elevationDeg={selectedState?.elevationDeg ?? 48}
              rangeKm={selectedState?.rangeKm ?? 620}
              rainFadeDb={weather?.linkImpact.fadeDb ?? 0.45}
              theme={theme}
              heightClass="h-[460px] sm:h-[520px]"
            />
          ) : viewMode === '3d' ? (
            <EarthGlobe3D
              satellites={satellites}
              liveStates={liveStates}
              groundTracks={groundTracks}
              selectedId={selectedSatId}
              onSelect={onSelectSat}
              station={station}
              theme={theme}
              palette={mapPalette}
            />
          ) : (
            <NzOrbitalMap
              satellites={satellites}
              liveStates={liveStates}
              groundTracks={groundTracks}
              selectedId={selectedSatId}
              onSelect={onSelectSat}
              station={station}
              showAllTracks={showAllTracks}
              nzGrid={nzGrid}
              radarManifest={radarManifest}
              theme={theme}
              palette={mapPalette}
              onTogglePalette={onToggleMapPalette}
              nvgConfig={nvgConfig}
              onChangeNvgConfig={onChangeNvgConfig}
              alertRangeKm={alertThresholds.satRangeKm}
              alertSatIds={alertSatIds}
              initialViewport="nz"
              initialOverlay="radar"
            />
          )}
        </div>

        {/* Selected Satellite Inspector */}
        {selectedSat && (
          <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800/80">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">{selectedSat.name}</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{selectedSat.designation}</p>
              </div>
              <Orbit className="h-4 w-4 shrink-0" style={{ color: SAT_COLORS[selectedSat.id] || '#38BDF8' }} />
            </div>

            <dl className="mt-4 space-y-2.5 font-mono text-xs tabular-nums">
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Position</dt>
                <dd className="text-right text-slate-900 dark:text-slate-100">
                  {selectedState?.valid
                    ? `${formatCoord(selectedState.lat, 'N', 'S')}, ${formatCoord(selectedState.lon, 'E', 'W')}`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Altitude / Velocity</dt>
                <dd className="text-slate-900 dark:text-slate-100">
                  {selectedState?.valid
                    ? `${selectedState.altKm.toFixed(1)} km · ${selectedState.velocityKmS.toFixed(2)} km/s`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Az / El ({station.name})</dt>
                <dd className={selectedState?.isVisible ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'}>
                  {selectedState?.valid
                    ? `${selectedState.azimuthDeg.toFixed(1)}° (${compassDirection(selectedState.azimuthDeg)}) · ${selectedState.elevationDeg.toFixed(1)}°`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Slant Range / Rate</dt>
                <dd className="text-slate-900 dark:text-slate-100">
                  {selectedState?.valid
                    ? `${selectedState.rangeKm.toFixed(0)} km (${selectedState.rangeRateKmS >= 0 ? '+' : ''}${selectedState.rangeRateKmS.toFixed(2)} km/s)`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Footprint / Period</dt>
                <dd className="text-slate-900 dark:text-slate-100">
                  {selectedState?.valid
                    ? `${Math.round(selectedState.footprintRadiusKm).toLocaleString()} km · ${selectedState.orbitalPeriodMin.toFixed(1)}m`
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800/80">
                <dt className="font-sans text-slate-500 dark:text-slate-400">RF Downlink</dt>
                <dd className="text-right text-sky-600 dark:text-sky-300">{selectedSat.downlink}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-sans text-slate-500 dark:text-slate-400">Data Source</dt>
                <dd className="text-right font-sans text-slate-700 dark:text-slate-300">{selectedSat.sourceNote}</dd>
              </div>
            </dl>

            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Active Two-Line Element (TLE)</span>
                <button
                  type="button"
                  onClick={() =>
                    onCopy(`${selectedSat.name}\n${selectedSat.line1}\n${selectedSat.line2}`, 'TLE')
                  }
                  className="flex items-center gap-1 text-sky-600 hover:text-sky-500 dark:text-sky-400"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
              <pre className="mt-1.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[10px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-300">
                {`${selectedSat.line1}\n${selectedSat.line2}`}
              </pre>
              {lastTleSync && (
                <div className="mt-2 font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                  Synced {new Date(lastTleSync).toLocaleTimeString('en-NZ', { hour12: false })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Doppler Antenna Pass Tracking + Elevation Profile + Upcoming Passes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Polar Sky Plot & Doppler Shift */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Antenna Sky Plot &amp; Doppler
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{station.name} horizon dome</p>
            </div>
            <Radio className="h-4 w-4 text-sky-500 dark:text-sky-400" />
          </div>

          <PolarSkyPlot
            liveState={selectedState}
            nextPass={upcomingPasses[0]}
            color={SAT_COLORS[selectedSatId] || '#38BDF8'}
            stationName={station.name}
          />

          {doppler && (
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 font-mono text-xs tabular-nums dark:border-slate-800/80">
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 dark:text-slate-400">Nominal Carrier</span>
                <span className="text-slate-900 dark:text-slate-100">{doppler.freqMhz.toFixed(4)} MHz</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 dark:text-slate-400">Live Doppler Δf</span>
                <span
                  className={
                    doppler.shiftHz >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }
                >
                  {doppler.shiftHz >= 0 ? '+' : ''}
                  {Math.abs(doppler.shiftHz) >= 1000
                    ? `${(doppler.shiftHz / 1000).toFixed(2)} kHz`
                    : `${doppler.shiftHz.toFixed(0)} Hz`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 dark:text-slate-400">Tuned RX Freq</span>
                <span className="font-semibold text-sky-600 dark:text-sky-300">
                  {doppler.correctedMhz.toFixed(5)} MHz
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 dark:text-slate-400">Pass Vector</span>
                <span className="font-sans text-slate-700 dark:text-slate-300">{doppler.trend}</span>
              </div>
            </div>
          )}
        </div>

        {/* Elevation Profile */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Elevation Profile (2 Hours)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedSat?.name} over {station.name}
              </p>
            </div>
            <Compass className="h-4 w-4 text-sky-500 dark:text-sky-400" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={elevationCurve} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="elGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={SAT_COLORS[selectedSatId] || '#38BDF8'} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={SAT_COLORS[selectedSatId] || '#38BDF8'} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="timeLabel" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={24} />
                <YAxis domain={[-90, 90]} tick={{ fill: tickColor, fontSize: 11 }} unit="°" />
                <ReferenceLine
                  y={0}
                  stroke="#10B981"
                  strokeDasharray="4 4"
                  label={{ value: '0°', fill: '#10B981', fontSize: 10, position: 'insideTopRight' }}
                />
                <Tooltip contentStyle={chartTooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="elevationDeg"
                  name="Elevation (°)"
                  stroke={SAT_COLORS[selectedSatId] || '#38BDF8'}
                  strokeWidth={2}
                  fill="url(#elGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Upcoming Passes */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Next Passes (24h NZ Time)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                AOS / Max Elevation / LOS
              </p>
            </div>
          </div>

          {upcomingPasses.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No passes above 5° in the next 24 hours.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 font-sans text-[11px] text-slate-500 dark:border-slate-800/90 dark:text-slate-400">
                    <th className="py-2 pr-2 font-medium">AOS</th>
                    <th className="py-2 pr-2 font-medium">Max El</th>
                    <th className="py-2 pr-2 font-medium">Dur</th>
                    <th className="py-2 text-right font-medium">Track</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {upcomingPasses.map((p, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pr-2 text-slate-800 dark:text-slate-200">{formatNzTime(p.aosTime)}</td>
                      <td
                        className={`py-2.5 pr-2 font-semibold ${
                          p.maxElevationDeg >= 40
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : p.maxElevationDeg >= 20
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-slate-500 dark:text-slate-300'
                        }`}
                      >
                        {p.maxElevationDeg.toFixed(1)}°
                      </td>
                      <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-300">{formatDuration(p.durationSec)}</td>
                      <td className="py-2.5 text-right text-slate-500 dark:text-slate-400">
                        {compassDirection(p.aosAzimuthDeg)}→{compassDirection(p.losAzimuthDeg)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Full Tabular AOS/LOS Pass Schedule */}
      <SatellitePassScheduleTable
        satellites={satellites}
        station={station}
        selectedSatId={selectedSatId}
        onSelectSat={onSelectSat}
        nowDate={nowDate}
      />

      {/* All-NZ Storm & Rain-Fade Watchlist */}
      {nzWatchlist.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800/80">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                New Zealand Storm &amp; Rain-Fade Watchlist (12 Stations)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sorted by highest Ku/Ka attenuation risk · Alerts trigger at {alertThresholds.rainFadeDb} dB fade or {alertThresholds.windGustKmh} km/h wind
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {nzWatchlist.filter((s) => s.alerts.length > 0).length} active advisories
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Station</th>
                  <th className="py-2 pr-3 text-right font-medium">Temp</th>
                  <th className="py-2 pr-3 text-right font-medium">Cloud</th>
                  <th className="py-2 pr-3 text-right font-medium">Rain</th>
                  <th className="py-2 pr-3 text-right font-medium">Wind</th>
                  <th className="py-2 pr-3 text-right font-medium">Pressure</th>
                  <th className="py-2 pr-3 text-right font-medium">Fade Est.</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800/60">
                {nzWatchlist.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-sans font-medium text-slate-900 dark:text-white">
                      {st.name} <span className="font-normal text-slate-400">· {st.region}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-700 dark:text-slate-200">{st.tempC.toFixed(1)}°C</td>
                    <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">{st.cloudPct}%</td>
                    <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">
                      {st.precipMm > 0 ? `${st.precipMm.toFixed(1)} mm` : `${st.rainProb}%`}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">
                      {Math.round(st.windKmh)} km/h {compassDirection(st.windDirDeg)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">{Math.round(st.pressureHpa)} hPa</td>
                    <td
                      className={`py-2.5 pr-3 text-right font-semibold ${
                        st.fadeDb >= alertThresholds.rainFadeDb
                          ? 'text-rose-600 dark:text-rose-400'
                          : st.fadeDb >= 1.1
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {st.fadeDb.toFixed(2)} dB
                    </td>
                    <td className="py-2.5 text-right font-sans">
                      {st.alerts.length > 0 ? (
                        <span className="text-amber-600 dark:text-amber-300">{st.alerts.join(' · ')}</span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">Nominal</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Station Detailed Forecast */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800/80">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Station Forecast — {station.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Live Open-Meteo telemetry correlated with NOAA weather satellites and Starlink rain fade
            </p>
          </div>
          {weather && (
            <div className="text-right font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <div>Observed {weather.current.observedAt.replace('T', ' ')} NZ</div>
              <div>
                {formatCoord(station.lat, 'N', 'S')} · {formatCoord(station.lon, 'E', 'W')}
              </div>
            </div>
          )}
        </div>

        {weatherError && !weather && (
          <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <span>{weatherError}. Try clicking Sync Feeds to retry.</span>
          </div>
        )}

        {weather && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: 'Temp',
                  val: `${weather.current.tempC.toFixed(1)}°C`,
                  sub: currentWeatherInfo?.label || '',
                  icon: currentWeatherInfo?.category === 'rain' ? CloudRain : currentWeatherInfo?.category === 'clear' ? Sun : Cloud,
                  tone: 'text-amber-500 dark:text-amber-400',
                },
                {
                  label: 'Wind',
                  val: `${Math.round(weather.current.windKmh)} km/h`,
                  sub: `Gusts ${Math.round(weather.current.windGustKmh)} · ${compassDirection(weather.current.windDirDeg)}`,
                  icon: Wind,
                  tone: 'text-sky-500 dark:text-sky-400',
                },
                {
                  label: 'Pressure',
                  val: `${Math.round(weather.current.pressureHpa)} hPa`,
                  sub: `Humidity ${weather.current.humidityPct}%`,
                  icon: Gauge,
                  tone: 'text-indigo-500 dark:text-indigo-400',
                },
                {
                  label: 'Cloud Cover',
                  val: `${weather.current.cloudPct}%`,
                  sub: `Feels ${weather.current.feelsLikeC.toFixed(1)}°C`,
                  icon: Cloud,
                  tone: 'text-slate-500 dark:text-slate-400',
                },
                {
                  label: 'Precipitation',
                  val: `${weather.current.precipMm.toFixed(1)} mm/h`,
                  sub: weather.current.precipMm > 0 ? 'Active rain' : 'Dry path',
                  icon: CloudRain,
                  tone: 'text-sky-500 dark:text-sky-400',
                },
                {
                  label: 'Rain-Fade Est.',
                  val: `${weather.linkImpact.fadeDb.toFixed(2)} dB`,
                  sub: `${weather.linkImpact.risk} impact`,
                  icon: Radio,
                  tone:
                    weather.linkImpact.risk === 'Elevated'
                      ? 'text-rose-500'
                      : weather.linkImpact.risk === 'Moderate'
                        ? 'text-amber-500'
                        : 'text-emerald-500',
                },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <div
                    key={m.label}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800/80 dark:bg-[#080C15]"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>{m.label}</span>
                      <Icon className={`h-3.5 w-3.5 ${m.tone}`} />
                    </div>
                    <div className="mt-2 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                      {m.val}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{m.sub}</div>
                  </div>
                );
              })}
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weather.hourly24} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis dataKey="time" tick={{ fill: tickColor, fontSize: 11 }} minTickGap={16} />
                  <YAxis yAxisId="temp" tick={{ fill: tickColor, fontSize: 11 }} unit="°" domain={['dataMin - 2', 'dataMax + 2']} />
                  <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tick={{ fill: tickColor, fontSize: 11 }} unit="%" />
                  <Tooltip contentStyle={chartTooltipStyle} />
                  <Area yAxisId="pct" type="monotone" dataKey="cloudPct" name="Cloud (%)" stroke="#64748B" fill="#64748B" fillOpacity={0.22} />
                  <Line yAxisId="pct" type="monotone" dataKey="rainProb" name="Rain Prob (%)" stroke="#0EA5E9" strokeWidth={2} dot={false} />
                  <Line yAxisId="temp" type="monotone" dataKey="tempC" name="Temp (°C)" stroke="#F59E0B" strokeWidth={2.2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div>
              <h4 className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-200">7-Day Outlook</h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {weather.daily7.map((day, idx) => {
                  const info = decodeWmoWeatherCode(day.weatherCode);
                  const dateLabel =
                    idx === 0
                      ? 'Today'
                      : new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-NZ', {
                          weekday: 'short',
                          day: 'numeric',
                        });
                  return (
                    <div
                      key={day.date}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800/80 dark:bg-[#080C15]"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-200">{dateLabel}</div>
                      <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{info.label}</div>
                      <div className="mt-2 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                        {Math.round(day.tempMaxC)}°{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">/ {Math.round(day.tempMinC)}°</span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span className={day.rainProbMax >= 50 ? 'text-sky-600 dark:text-sky-400' : ''}>
                          {day.rainProbMax}% rain
                        </span>
                        <span>{Math.round(day.windMaxKmh)} km/h</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
