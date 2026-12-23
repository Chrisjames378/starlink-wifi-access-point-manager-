import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ToastState } from '../types';

export function StatCard({
  title,
  value,
  sub,
  icon: Icon,
  accent,
}: {
  title: string;
  value: string;
  sub: string;
  icon: LucideIcon;
  accent: 'sky' | 'emerald' | 'amber' | 'indigo';
}) {
  const toneMap = {
    sky: 'text-sky-600 dark:text-sky-400',
    emerald: 'text-emerald-600 dark:text-emerald-400',
    amber: 'text-amber-600 dark:text-amber-400',
    indigo: 'text-indigo-600 dark:text-indigo-400',
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800/90 dark:bg-[#0D131F] dark:hover:border-slate-700/90">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{title}</span>
        <Icon className={`h-4 w-4 shrink-0 ${toneMap[accent]}`} />
      </div>
      <div className="mt-3 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
        {value}
      </div>
      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{sub}</div>
    </div>
  );
}

export function ToggleRow({
  label,
  desc,
  enabled,
  onToggle,
}: {
  label: string;
  desc: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200 py-3.5 last:border-b-0 dark:border-slate-800/80">
      <div>
        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{label}</div>
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{desc}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
          enabled
            ? 'border-sky-500/60 bg-sky-500'
            : 'border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            enabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function ToastBanner({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;
  return (
    <div
      role="status"
      className="fixed bottom-20 right-4 z-50 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 text-sm font-medium text-slate-900 shadow-2xl backdrop-blur md:bottom-5 md:right-5 dark:border-slate-700 dark:bg-[#0F172A]/95 dark:text-slate-100"
    >
      {toast.type === 'error' ? (
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
      ) : toast.type === 'info' ? (
        <Info className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />
      ) : (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
      )}
      <span>{toast.msg}</span>
    </div>
  );
}
