import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, Scissors, X } from 'lucide-react';
import type { VoucherItem } from '../types';

type PrintLayout = '2col' | '3col' | '1col';

export function BatchVoucherPrintModal({
  vouchers,
  open,
  onClose,
}: {
  vouchers: VoucherItem[];
  open: boolean;
  onClose: () => void;
}) {
  const [layout, setLayout] = useState<PrintLayout>('2col');
  const [ssidLabel, setSsidLabel] = useState('SkyLink Guest Wi-Fi');
  const [cutGuides, setCutGuides] = useState(true);

  if (!open || vouchers.length === 0) return null;

  const gridScreenClass =
    layout === '3col'
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : layout === '1col'
        ? 'grid-cols-1 max-w-md mx-auto'
        : 'grid-cols-1 sm:grid-cols-2';

  const printGridClass =
    layout === '3col'
      ? 'print-grid-3'
      : layout === '1col'
        ? 'print-grid-1'
        : 'print-ticket-grid';

  const qrSize = layout === '3col' ? 68 : layout === '1col' ? 104 : 84;
  const generatedLabel = new Date().toLocaleString('en-NZ', {
    timeZone: 'Pacific/Auckland',
    hour12: false,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4">
      <div className="print-area max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl sm:p-6 dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-100">
        {/* Non-print toolbar */}
        <div className="no-print mb-5 space-y-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Batch Print Voucher Sheet</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {vouchers.length} scannable QR ticket{vouchers.length === 1 ? '' : 's'} formatted for A4 printing
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Sheet
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="batch-ssid" className="text-slate-500 dark:text-slate-400">
                Network Label
              </label>
              <input
                id="batch-ssid"
                type="text"
                value={ssidLabel}
                maxLength={40}
                onChange={(e) => setSsidLabel(e.target.value)}
                className="w-44 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#06090F]">
                {(
                  [
                    { id: '2col', label: '2-Col A4' },
                    { id: '3col', label: '3-Col Compact' },
                    { id: '1col', label: 'Receipt' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayout(opt.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                      layout === opt.id
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setCutGuides((v) => !v)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                  cutGuides
                    ? 'border-sky-500/50 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : 'border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                <Scissors className="h-3.5 w-3.5" />
                Cut Guides
              </button>
            </div>
          </div>
        </div>

        {/* Printable Sheet Header */}
        <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {ssidLabel.trim() || 'SkyLink Guest Wi-Fi'} — Access Voucher Batch
          </span>
          <span className="font-mono tabular-nums">
            {vouchers.length} tickets · {generatedLabel} NZ
          </span>
        </div>

        <div className={`${printGridClass} grid gap-3.5 ${gridScreenClass}`}>
          {vouchers.map((v) => {
            const expiryText =
              v.expiresAt > 0
                ? new Date(v.expiresAt).toLocaleString('en-NZ', {
                    timeZone: 'Pacific/Auckland',
                    day: '2-digit',
                    month: 'short',
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'No expiry set';

            return (
              <div
                key={v.id}
                className={`print-ticket-card flex items-center gap-3.5 rounded-xl bg-slate-50 p-3.5 dark:bg-[#080C15] ${
                  cutGuides
                    ? 'border border-dashed border-slate-400 dark:border-slate-600'
                    : 'border border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="shrink-0 rounded-lg bg-white p-1.5 shadow-sm">
                  <QRCodeSVG
                    value={`https://skylink-nz.local/portal?code=${encodeURIComponent(v.code)}`}
                    size={qrSize}
                    level="M"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {ssidLabel.trim() || 'SkyLink Wi-Fi'} · {v.duration}
                  </div>
                  <div
                    className={`mt-1 truncate font-mono font-bold tracking-wide text-sky-600 dark:text-sky-400 ${
                      layout === '3col' ? 'text-sm' : 'text-base'
                    }`}
                  >
                    {v.code}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                    Valid until: {expiryText} NZ
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    Scan QR to join · VoWiFi ready
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
