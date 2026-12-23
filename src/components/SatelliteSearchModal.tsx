import React, { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { QUICK_ADD_SATELLITES } from '../data/initialData';
import type { SatelliteTle } from '../types';

interface SearchResult {
  name: string;
  noradId: number;
  line1: string;
  line2: string;
}

export function SatelliteSearchModal({
  open,
  onClose,
  onAddSatellite,
  existingNoradIds,
}: {
  open: boolean;
  onClose: () => void;
  onAddSatellite: (sat: SatelliteTle) => void;
  existingNoradIds: Set<number>;
}) {
  const [mode, setMode] = useState<'search' | 'tle'>('search');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult[]>([]);

  // Manual TLE paste
  const [tleName, setTleName] = useState('');
  const [tleText, setTleText] = useState('');
  const [freqInput, setFreqInput] = useState('137.1');

  if (!open) return null;

  const runSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setResults([]);
    try {
      const res = await fetch(`/api/satellites/search?q=${encodeURIComponent(q)}`);
      const data = (await res.json()) as { matches?: SearchResult[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setResults(data.matches || []);
      if ((data.matches || []).length === 0) {
        setError(`No active CelesTrak satellites matched "${q}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search CelesTrak');
    } finally {
      setLoading(false);
    }
  };

  const addFromResult = (item: SearchResult) => {
    const isWeather = /NOAA|METEOR|METOP|HIMAWARI|GOES|FENGYUN/i.test(item.name);
    const isStarlink = /STARLINK/i.test(item.name);
    const sat: SatelliteTle = {
      id: `custom-${item.noradId}`,
      noradId: item.noradId,
      name: item.name,
      shortLabel: item.name.length > 10 ? item.name.slice(0, 10) : item.name,
      designation: `NORAD ${item.noradId} · Added via CelesTrak`,
      group: isWeather ? 'noaa' : isStarlink ? 'starlink' : 'custom',
      mission: isWeather ? 'Weather Observation Satellite' : isStarlink ? 'LEO Broadband Relay' : 'Custom Tracked Object',
      downlink: isWeather ? '137.9125 MHz / 1707 MHz' : isStarlink ? 'Ku / Ka-Band · 10.7–12.7 GHz' : '145.800 MHz (VHF/UHF)',
      nominalFreqMhz: isStarlink ? 11700 : isWeather ? 137.9125 : 145.8,
      line1: item.line1,
      line2: item.line2,
      source: 'celestrak',
      sourceNote: 'Live CelesTrak search import',
      fetchedAt: new Date().toISOString(),
      isCustom: true,
    };
    onAddSatellite(sat);
    onClose();
  };

  const addManualTle = () => {
    const lines = tleText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const line1 = lines.find((l) => l.startsWith('1 ') && l.length >= 68);
    const line2 = lines.find((l) => l.startsWith('2 ') && l.length >= 68);
    if (!line1 || !line2) {
      setError('Paste valid 69-character TLE Line 1 and Line 2.');
      return;
    }
    const noradId = Number(line1.slice(2, 7).trim()) || Math.floor(Math.random() * 90000 + 10000);
    const name = tleName.trim() || `CUSTOM-${noradId}`;
    const freq = Number(freqInput) || 137.1;
    onAddSatellite({
      id: `custom-${noradId}-${Date.now()}`,
      noradId,
      name,
      shortLabel: name.slice(0, 10),
      designation: `NORAD ${noradId} · Custom TLE`,
      group: 'custom',
      mission: 'Custom Imported Ephemeris',
      downlink: `${freq.toFixed(3)} MHz`,
      nominalFreqMhz: freq,
      line1,
      line2,
      source: 'custom',
      sourceNote: 'Manually pasted TLE',
      fetchedAt: new Date().toISOString(),
      isCustom: true,
    });
    setTleName('');
    setTleText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-100">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold">Add Satellite to Tracker</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search live CelesTrak GP records or paste a custom Two-Line Element (TLE)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-[#06090F]">
          <button
            type="button"
            onClick={() => {
              setMode('search');
              setError(null);
            }}
            className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${
              mode === 'search'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Search CelesTrak
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('tle');
              setError(null);
            }}
            className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${
              mode === 'tle'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Paste Custom TLE
          </button>
        </div>

        {mode === 'search' ? (
          <div className="mt-4 space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runSearch()}
                  placeholder="Name or NORAD ID (e.g. ISS, 41866, METOP)"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => runSearch()}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 whitespace-nowrap"
              >
                {loading ? 'Searching…' : 'Search'}
              </button>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Popular NZ / Weather Presets
              </div>
              <div className="grid grid-cols-2 gap-2">
                {QUICK_ADD_SATELLITES.map((p) => {
                  const alreadyAdded = existingNoradIds.has(Number(p.noradId));
                  return (
                    <button
                      key={p.noradId}
                      type="button"
                      disabled={loading || alreadyAdded}
                      onClick={() => {
                        setQuery(p.noradId);
                        runSearch(p.noradId);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition-colors hover:border-sky-500/60 disabled:opacity-50 dark:border-slate-800 dark:bg-[#080C15]"
                    >
                      <div className="flex items-center justify-between font-medium">
                        <span>{p.label}</span>
                        <span className="font-mono text-[10px] text-slate-400">{p.noradId}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {alreadyAdded ? 'Already tracked' : p.mission}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                {error}
              </div>
            )}

            {results.length > 0 && (
              <div className="max-h-52 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {results.map((r) => {
                  const added = existingNoradIds.has(r.noradId);
                  return (
                    <div
                      key={r.noradId}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{r.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">NORAD {r.noradId}</div>
                      </div>
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => addFromResult(r)}
                        className="flex items-center gap-1 rounded-md bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                        {added ? 'Tracked' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Satellite Name
                </label>
                <input
                  type="text"
                  value={tleName}
                  onChange={(e) => setTleName(e.target.value)}
                  placeholder="e.g. STARLINK-G15-18"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Downlink (MHz)
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={freqInput}
                  onChange={(e) => setFreqInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Two-Line Element (Lines 1 &amp; 2)
              </label>
              <textarea
                rows={4}
                value={tleText}
                onChange={(e) => setTleText(e.target.value)}
                placeholder={'1 25544U 98067A   ...\n2 25544  51.6400 ...'}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-[11px] focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F]"
              />
            </div>
            {error && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                {error}
              </div>
            )}
            <button
              type="button"
              onClick={addManualTle}
              className="w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Add Custom Satellite
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
