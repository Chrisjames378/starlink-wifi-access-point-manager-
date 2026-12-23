import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  Printer,
  QrCode,
  Send,
  X,
} from 'lucide-react';
import type { VoucherItem } from '../types';

type DispatchTab = 'qr' | 'sms' | 'email';

interface DispatchStatus {
  smsRelayConfigured: boolean;
  emailRelayConfigured: boolean;
  nativeFallbackReady: boolean;
}

interface DispatchOutcome {
  tone: 'ok' | 'info' | 'error';
  text: string;
  nativeLink?: string;
  normalizedTo?: string;
  preview?: string;
}

function previewNormalizeNzPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (/^0[2-9]\d{6,10}$/.test(cleaned)) return `+64${cleaned.slice(1)}`;
  if (/^64\d{7,10}$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
}

export function QrVoucherModal({
  voucher,
  onClose,
  onCopy,
  onDispatched,
}: {
  voucher: VoucherItem | null;
  onClose: () => void;
  onCopy: (code: string, label?: string) => void;
  onDispatched?: (channel: 'sms' | 'email', recipient: string, code: string) => void;
}) {
  const [tab, setTab] = useState<DispatchTab>('qr');
  const [dispatchStatus, setDispatchStatus] = useState<DispatchStatus | null>(null);
  const [phone, setPhone] = useState('021 ');
  const [email, setEmail] = useState('');
  const [guestName, setGuestName] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [smsOutcome, setSmsOutcome] = useState<DispatchOutcome | null>(null);
  const [emailOutcome, setEmailOutcome] = useState<DispatchOutcome | null>(null);

  useEffect(() => {
    if (!voucher) return;
    setTab('qr');
    setSmsOutcome(null);
    setEmailOutcome(null);
    fetch('/api/dispatch/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setDispatchStatus(data as DispatchStatus);
      })
      .catch(() => {
        // Non-fatal: native sms:/mailto: links always work
      });
  }, [voucher]);

  if (!voucher) return null;

  const portalPayload = `https://skylink-nz.local/portal?code=${encodeURIComponent(voucher.code)}`;
  const normalizedPhonePreview = previewNormalizeNzPhone(phone);
  const isPhoneValid = /^\+[1-9]\d{6,14}$/.test(normalizedPhonePreview);
  const cleanEmail = email.trim().toLowerCase();
  const isEmailValid = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}$/.test(cleanEmail);

  const smsBodyPreview = [
    `SkyLink NZ Wi-Fi Voucher (${voucher.duration})`,
    `Code: ${voucher.code}`,
    note.trim() ? `Note: ${note.trim()}` : '',
    'Join SkyLink Wi-Fi and enter this code on the portal.',
  ]
    .filter(Boolean)
    .join('\n');

  const emailSubject = `SkyLink NZ Wi-Fi Voucher: ${voucher.code} (${voucher.duration})`;
  const emailBodyPreview = [
    guestName.trim() ? `Kia ora ${guestName.trim()},` : 'Kia ora,',
    '',
    `Here is your SkyLink NZ Starlink Wi-Fi access voucher (${voucher.duration}):`,
    `Voucher Code: ${voucher.code}`,
    note.trim() ? `Note: ${note.trim()}` : '',
    '',
    'To connect:',
    '1. Join the SkyLink NZ Wi-Fi network.',
    `2. Open the captive portal and enter ${voucher.code}.`,
    `Direct portal link: ${portalPayload}`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const directSmsHref = isPhoneValid
    ? `sms:${encodeURIComponent(normalizedPhonePreview)}?&body=${encodeURIComponent(smsBodyPreview)}`
    : `sms:?&body=${encodeURIComponent(smsBodyPreview)}`;

  const directMailHref = isEmailValid
    ? `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBodyPreview)}`
    : `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBodyPreview)}`;

  const handleSendSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setSmsOutcome(null);
    try {
      const res = await fetch('/api/dispatch/sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: phone.trim(),
          code: voucher.code,
          duration: voucher.duration,
          guestName: guestName.trim(),
          note: note.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        normalizedPhone?: string;
        nativeLink?: string;
        preview?: string;
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        setSmsOutcome({ tone: 'error', text: data.error || `SMS check failed (HTTP ${res.status}).` });
      } else if (data.sent) {
        setSmsOutcome({
          tone: 'ok',
          text: `Voucher ${voucher.code} queued to ${data.normalizedPhone || normalizedPhonePreview} via SMS relay.`,
          nativeLink: data.nativeLink,
          normalizedTo: data.normalizedPhone,
          preview: data.preview,
        });
        onDispatched?.('sms', data.normalizedPhone || normalizedPhonePreview, voucher.code);
      } else {
        setSmsOutcome({
          tone: 'info',
          text:
            data.reason ||
            'Ready to open in your device SMS app or copy text below.',
          nativeLink: data.nativeLink || directSmsHref,
          normalizedTo: data.normalizedPhone || normalizedPhonePreview,
          preview: data.preview || smsBodyPreview,
        });
        onDispatched?.('sms', data.normalizedPhone || normalizedPhonePreview, voucher.code);
      }
    } catch {
      setSmsOutcome({
        tone: 'info',
        text: 'Server relay unreachable right now — use Open SMS App or Copy SMS Text below.',
        nativeLink: directSmsHref,
        preview: smsBodyPreview,
      });
    } finally {
      setSending(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setEmailOutcome(null);
    try {
      const res = await fetch('/api/dispatch/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: cleanEmail,
          code: voucher.code,
          duration: voucher.duration,
          guestName: guestName.trim(),
          note: note.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        email?: string;
        nativeLink?: string;
        preview?: string;
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        setEmailOutcome({ tone: 'error', text: data.error || `Email check failed (HTTP ${res.status}).` });
      } else if (data.sent) {
        setEmailOutcome({
          tone: 'ok',
          text: `Voucher ${voucher.code} sent to ${data.email || cleanEmail} via Resend email relay.`,
          nativeLink: data.nativeLink,
          normalizedTo: data.email,
          preview: data.preview,
        });
        onDispatched?.('email', data.email || cleanEmail, voucher.code);
      } else {
        setEmailOutcome({
          tone: 'info',
          text:
            data.reason ||
            'Ready to open in your Mail app or copy formatted email below.',
          nativeLink: data.nativeLink || directMailHref,
          normalizedTo: data.email || cleanEmail,
          preview: data.preview || emailBodyPreview,
        });
        onDispatched?.('email', data.email || cleanEmail, voucher.code);
      }
    } catch {
      setEmailOutcome({
        tone: 'info',
        text: 'Server relay unreachable right now — use Open Mail App or Copy Email below.',
        nativeLink: directMailHref,
        preview: emailBodyPreview,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="print-area max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#0D131F] dark:text-slate-100">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Wi-Fi Access Voucher</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              SkyLink NZ · {voucher.duration} · <span className="font-mono text-sky-600 dark:text-sky-400">{voucher.code}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="no-print rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="no-print mt-4 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs dark:border-slate-800 dark:bg-[#06090F]">
          {([
            { id: 'qr', label: 'QR & Print', icon: QrCode },
            { id: 'sms', label: 'SMS', icon: MessageSquare },
            { id: 'email', label: 'Email', icon: Mail },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                tab === id
                  ? 'bg-white text-sky-600 shadow-sm dark:bg-[#0D131F] dark:text-sky-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* QR & Print Tab */}
        {tab === 'qr' && (
          <div className="mt-4">
            <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-4">
              <QRCodeSVG value={portalPayload} size={168} level="M" />
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-center dark:border-slate-800 dark:bg-[#06090F]">
              <div className="text-xs text-slate-500 dark:text-slate-400">Voucher Code</div>
              <div className="mt-1 font-mono text-xl font-semibold tracking-wider text-sky-600 tabular-nums dark:text-sky-400">
                {voucher.code}
              </div>
            </div>

            <div className="no-print mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCopy(voucher.code, 'voucher code')}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-200 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Code
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Ticket
              </button>
            </div>
          </div>
        )}

        {/* SMS Tab */}
        {tab === 'sms' && (
          <form onSubmit={handleSendSms} className="no-print mt-4 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Relay:{' '}
                <strong className={dispatchStatus?.smsRelayConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'}>
                  {dispatchStatus?.smsRelayConfigured ? 'Server Webhook Ready' : 'Device SMS + Copy Ready'}
                </strong>
              </span>
              <span className="font-mono text-[10px]">NZ auto-format (+64)</span>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Mobile Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="021 123 4567 or +64211234567"
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
              />
              {phone.trim().length > 2 && (
                <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  Normalized:{' '}
                  <span className={isPhoneValid ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {normalizedPhonePreview || '—'} {isPhoneValid ? '✓' : '(enter NZ or +country number)'}
                  </span>
                </div>
              )}
            </div>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder="Optional note (e.g. Bay 4 Campervan)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-200"
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] whitespace-pre-wrap text-slate-700 dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-300">
              {smsBodyPreview}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="submit"
                disabled={sending || !isPhoneValid}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? 'Dispatching…' : dispatchStatus?.smsRelayConfigured ? 'Send SMS' : 'Prepare SMS'}
              </button>
              <a
                href={directSmsHref}
                onClick={() => isPhoneValid && onDispatched?.('sms', normalizedPhonePreview, voucher.code)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open SMS App
              </a>
            </div>

            <button
              type="button"
              onClick={() => onCopy(smsBodyPreview, 'SMS text')}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy SMS Message
            </button>

            {smsOutcome && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  smsOutcome.tone === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : smsOutcome.tone === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                }`}
              >
                {smsOutcome.tone === 'ok' && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <span>{smsOutcome.text}</span>
              </div>
            )}
          </form>
        )}

        {/* Email Tab */}
        {tab === 'email' && (
          <form onSubmit={handleSendEmail} className="no-print mt-4 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Relay:{' '}
                <strong className={dispatchStatus?.emailRelayConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'}>
                  {dispatchStatus?.emailRelayConfigured ? 'Resend API Ready' : 'Mail App + Copy Ready'}
                </strong>
              </span>
              <span className="font-mono text-[10px]">HTML + Plaintext</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Guest Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="guest@example.co.nz"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Guest Name (optional)
                </label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  maxLength={60}
                  placeholder="Sam"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#06090F] dark:text-white"
                />
              </div>
            </div>

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={140}
              placeholder="Optional note (e.g. Site 12 Campervan — welcome!)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-200"
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-slate-800 dark:bg-[#06090F]">
              <div className="mb-1 font-semibold text-slate-800 dark:text-slate-200">{emailSubject}</div>
              <div className="whitespace-pre-wrap text-slate-600 dark:text-slate-400">{emailBodyPreview}</div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="submit"
                disabled={sending || !isEmailValid}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? 'Sending…' : dispatchStatus?.emailRelayConfigured ? 'Send Email' : 'Prepare Email'}
              </button>
              <a
                href={directMailHref}
                onClick={() => isEmailValid && onDispatched?.('email', cleanEmail, voucher.code)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Mail App
              </a>
            </div>

            <button
              type="button"
              onClick={() => onCopy(`${emailSubject}\n\n${emailBodyPreview}`, 'email message')}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Email Message
            </button>

            {emailOutcome && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  emailOutcome.tone === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : emailOutcome.tone === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                }`}
              >
                {emailOutcome.tone === 'ok' && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <span>{emailOutcome.text}</span>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
