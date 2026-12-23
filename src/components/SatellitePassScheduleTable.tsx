import React, { useMemo, useState } from 'react';
import { CalendarClock, Download, Radio } from 'lucide-react';
import type { NzStation, SatelliteTle } from '../types';
import { compassDirection } from '../data/initialData';
import { predictNextPasses } from '../utils/orbital';
import { SAT_COLORS } from './NzOrbitalMap';

interface ScheduledPassRow {
  id: string;
  satId: string;
  satName: string;
  group: 'starlink' | 'noaa' | 'custom';
  source: SatelliteTle['source'];
  downlink: string;
  aosTime: Date;
  tcaTime: Date;
  losTime: Date;
  maxElevationDeg: number;
  durationSec: number;
  aosAzimuthDeg: number;
  losAzimuthDeg: number;
}

export function SatellitePassScheduleTable({
  satellites,
  station,
  selectedSatId,
  onSelectSat,
  nowDate,
}: {
  satellites: SatelliteTle[];
  station: NzStation;
  selectedSatId: string;
  onSelectSat: (id: string) => void;
  nowDate: Date;
}) {
  const [groupFilter, setGroupFilter] = useState<'all' | 'starlink' | 'noaa'>('all');
  const [windowHours, setWindowHours] = useState<12 | 24 | 48>(24);
  const [minEl, setMinEl] = useState<number>(10);

  // Recompute pass table once per 2 minutes so orbital math stays super snappy
  const twoMinBucket = Math.floor(nowDate.getTime() / 120_000);

  const rows = useMemo<ScheduledPassRow[]>(() => {
    const start = new Date(twoMinBucket * 120_000);
    const out: ScheduledPassRow[] = [];
    for (const sat of satellites) {
      if (groupFilter !== 'all' && sat.group !== groupFilter) continue;
      const passes = predictNextPasses(sat, station, start, windowHours, minEl);
      passes.forEach((p, idx) => {
        out.push({
          id: `${sat.id}-${p.aosTime.getTime()}-${idx}`,
          satId: sat.id,
          satName: sat.name,
          group: sat.group,
          source: sat.source,
          downlink: sat.downlink,
          aosTime: p.aosTime,
          tcaTime: p.tcaTime,
          losTime: p.losTime,
          maxElevationDeg: p.maxElevationDeg,
          durationSec: p.durationSec,
          aosAzimuthDeg: p.aosAzimuthDeg,
          losAzimuthDeg: p.losAzimuthDeg,
        });
      });
    }
    return out.sort((a, b) => a.aosTime.getTime() - b.aosTime.getTime());
  }, [satellites, station, twoMinBucket, groupFilter, windowHours, minEl]);

  const fmtNzDateTime = (d: Date) =>
    d.toLocaleString('en-NZ', {
      timeZone: 'Pacific/Auckland',
      day: '2-digit',
      month: 'short',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  const fmtDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const sanitize = (v: unknown) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Station',
      'Satellite',
      'Group',
      'Source',
      'AOS_NZ',
      'TCA_Peak_NZ',
      'LOS_NZ',
      'MaxElevationDeg',
      'DurationSec',
      'AOS_AzimuthDeg',
      'LOS_AzimuthDeg',
      'Downlink',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          station.name,
          r.satName,
          r.group,
          r.source,
          fmtNzDateTime(r.aosTime),
          fmtNzDateTime(r.tcaTime),
          fmtNzDateTime(r.losTime),
          r.maxElevationDeg.toFixed(1),
          r.durationSec,
          r.aosAzimuthDeg.toFixed(1),
          r.losAzimuthDeg.toFixed(1),
          r.downlink,
        ]
          .map(sanitize)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skylink-passes-${station.id}-${windowHours}h.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800/80">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <CalendarClock className="h-4 w-4 text-sky-500 dark:text-sky-400" />
            Upcoming Satellite Pass Schedule — {station.name} (AOS / LOS)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Exact Pacific/Auckland times for Starlink and NOAA orbital passes · Showing {rows.length} pass
            {rows.length === 1 ? '' : 'es'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#06090F]">
            {(['all', 'starlink', 'noaa'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupFilter(g)}
                className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                  groupFilter === g
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {g === 'noaa' ? 'NOAA' : g}
              </button>
            ))}
          </div>

          <select
            aria-label="Pass window"
            value={windowHours}
            onChange={(e) => setWindowHours(Number(e.target.value) as 12 | 24 | 48)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-200"
          >
            <option value={12}>Next 12h</option>
            <option value={24}>Next 24h</option>
            <option value={48}>Next 48h</option>
          </select>

          <select
            aria-label="Minimum peak elevation"
            value={minEl}
            onChange={(e) => setMinEl(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-200"
          >
            <option value={5}>Min 5° El</option>
            <option value={10}>Min 10° El</option>
            <option value={20}>Min 20° El</option>
            <option value={30}>Min 30° El</option>
          </select>

          <button
            type="button"
            disabled={rows.length === 0}
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-500/60 hover:text-sky-600 disabled:opacity-50 dark:border-slate-700 dark:bg-[#06090F] dark:text-slate-200 dark:hover:text-sky-300 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No passes above {minEl}° elevation found in the next {windowHours} hours. Lower the minimum elevation or expand the window.
        </div>
      ) : (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="sticky top-0 bg-white dark:bg-[#0D131F]">
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Satellite</th>
                <th className="py-2 pr-3 font-medium">AOS (Rise)</th>
                <th className="py-2 pr-3 font-medium">Peak (TCA)</th>
                <th className="py-2 pr-3 font-medium">LOS (Set)</th>
                <th className="py-2 pr-3 text-right font-medium">Max El</th>
                <th className="py-2 pr-3 text-right font-medium">Duration</th>
                <th className="py-2 pr-3 font-medium">Azimuth</th>
                <th className="py-2 text-right font-medium">Downlink / Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800/60">
              {rows.map((row) => {
                const isSelected = row.satId === selectedSatId;
                const activeNow =
                  nowDate.getTime() >= row.aosTime.getTime() &&
                  nowDate.getTime() <= row.losTime.getTime();
                return (
                  <tr
                    key={row.id}
                    onClick={() => onSelectSat(row.satId)}
                    className={`cursor-pointer transition-colors ${
                      activeNow
                        ? 'bg-emerald-500/10'
                        : isSelected
                          ? 'bg-sky-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-sans">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: SAT_COLORS[row.satId] || (row.group === 'noaa' ? '#10B981' : '#38BDF8') }}
                        />
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {row.satName}
                        </span>
                        {activeNow && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Radio className="h-2.5 w-2.5" /> LIVE
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-100 whitespace-nowrap">
                      {fmtNzDateTime(row.aosTime)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fmtNzDateTime(row.tcaTime)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-100 whitespace-nowrap">
                      {fmtNzDateTime(row.losTime)}
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right font-semibold ${
                        row.maxElevationDeg >= 40
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : row.maxElevationDeg >= 20
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {row.maxElevationDeg.toFixed(1)}°
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fmtDuration(row.durationSec)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {Math.round(row.aosAzimuthDeg)}° {compassDirection(row.aosAzimuthDeg)} →{' '}
                      {Math.round(row.losAzimuthDeg)}° {compassDirection(row.losAzimuthDeg)}
                    </td>
                    <td className="py-2.5 text-right font-sans">
                      <div className="truncate text-[11px] text-slate-700 dark:text-slate-300">
                        {row.downlink.split('·')[0].trim()}
                      </div>
                      <div
                        className={`font-mono text-[10px] ${
                          row.source === 'celestrak'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {row.source === 'celestrak' ? 'live celestrak' : 'ephemeris'}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
