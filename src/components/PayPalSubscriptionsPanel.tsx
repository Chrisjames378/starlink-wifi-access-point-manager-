import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Repeat,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PayPalStatusPayload, PayPalSubscriptionItem } from '../types';

interface PayPalSubscriptionsPanelProps {
  subscriptions: PayPalSubscriptionItem[];
  onAddSubscription: (sub: PayPalSubscriptionItem) => void;
  onUpdateStatus: (id: string, status: PayPalSubscriptionItem['status']) => void;
  onNotify: (text: string) => void;
}

const DEFAULT_PLANS = [
  {
    id: 'weekly-starter',
    name: 'Weekly Starter',
    billingCycle: 'week' as const,
    priceNzd: 8,
    description: 'Light browsing, email & VoWiFi · 1 device',
    paypalPlanIdConfigured: false,
  },
  {
    id: 'weekly-unlimited',
    name: 'Weekly Unlimited',
    billingCycle: 'week' as const,
    priceNzd: 12,
    description: 'Auto-renewing 7-day Starlink Wi-Fi pass · 1–2 devices',
    paypalPlanIdConfigured: false,
  },
  {
    id: 'monthly-solo',
    name: 'Monthly Solo',
    billingCycle: 'month' as const,
    priceNzd: 25,
    description: 'Budget 30-day remote work & VoWiFi plan · 2 devices',
    paypalPlanIdConfigured: false,
  },
  {
    id: 'monthly-camper',
    name: 'Monthly Camper',
    billingCycle: 'month' as const,
    priceNzd: 39,
    description: 'Auto-renewing 30-day campground & motorhome plan · 4 devices',
    paypalPlanIdConfigured: false,
  },
  {
    id: 'monthly-family',
    name: 'Monthly Family & Pro',
    billingCycle: 'month' as const,
    priceNzd: 59,
    description: 'Priority QoS & VoWiFi monthly plan · up to 8 devices',
    paypalPlanIdConfigured: false,
  },
];

function statusTone(status: PayPalSubscriptionItem['status']) {
  switch (status) {
    case 'ACTIVE':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    case 'APPROVAL_PENDING':
      return 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300';
    case 'SUSPENDED':
      return 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    case 'CANCELLED':
      return 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300';
  }
}

export function PayPalSubscriptionsPanel({
  subscriptions,
  onAddSubscription,
  onUpdateStatus,
  onNotify,
}: PayPalSubscriptionsPanelProps) {
  const [ppStatus, setPpStatus] = useState<PayPalStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [selectedPlanId, setSelectedPlanId] = useState('monthly-camper');
  const [subscriberName, setSubscriberName] = useState('');
  const [email, setEmail] = useState('');
  const [creating, setCreating] = useState(false);
  const [createFeedback, setCreateFeedback] = useState<{
    tone: 'ok' | 'info' | 'error';
    text: string;
    approveUrl?: string | null;
  } | null>(null);

  const [verifyId, setVerifyId] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{ tone: 'ok' | 'info' | 'error'; text: string } | null>(null);
  const [projectedCounts, setProjectedCounts] = useState<Record<string, number>>({
    'weekly-starter': 4,
    'weekly-unlimited': 6,
    'monthly-solo': 5,
    'monthly-camper': 8,
    'monthly-family': 3,
  });

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/paypal/status');
      if (res.ok) setPpStatus((await res.json()) as PayPalStatusPayload);
    } catch {
      // Non-fatal
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const plans = ppStatus?.plans?.length ? ppStatus.plans : DEFAULT_PLANS;
  const activeSubs = subscriptions.filter((s) => s.status === 'ACTIVE');
  const mrrNzd = activeSubs.reduce(
    (sum, s) => sum + (s.billingCycle === 'week' ? s.amountNzd * 4.33 : s.amountNzd),
    0
  );
  const arrNzd = mrrNzd * 12;

  const exportSubscriptionsCsv = () => {
    const header = ['Subscription ID', 'Subscriber', 'Email', 'Plan', 'Cycle', 'Amount NZD', 'Status', 'Started', 'Next Billing', 'Source'];
    const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = subscriptions.map((s) =>
      [s.id, s.subscriberName, s.email, s.planName, s.billingCycle, s.amountNzd, s.status, s.startedAt, s.nextBilling, s.source]
        .map(escape)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skylink-paypal-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${subscriptions.length} PayPal subscription record(s) to CSV`);
  };

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    const plan = plans.find((p) => p.id === selectedPlanId);
    if (!plan) return;
    setCreating(true);
    setCreateFeedback(null);

    try {
      const res = await fetch('/api/paypal/subscriptions/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: plan.id,
          subscriberName: subscriberName.trim(),
          email: email.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        live?: boolean;
        subscriptionId?: string | null;
        status?: PayPalSubscriptionItem['status'] | 'not_configured';
        approveUrl?: string | null;
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        setCreateFeedback({ tone: 'error', text: data.error || `PayPal API returned HTTP ${res.status}.` });
      } else if (data.live && data.subscriptionId) {
        const nextDate = new Date(Date.now() + (plan.billingCycle === 'week' ? 7 : 30) * 86_400_000)
          .toISOString()
          .slice(0, 10);
        onAddSubscription({
          id: data.subscriptionId,
          subscriberName: subscriberName.trim() || 'SkyLink Guest',
          email: email.trim().toLowerCase(),
          planId: plan.id,
          planName: plan.name,
          billingCycle: plan.billingCycle,
          amountNzd: plan.priceNzd,
          status: data.status === 'ACTIVE' ? 'ACTIVE' : 'APPROVAL_PENDING',
          source: 'paypal-live',
          startedAt: new Date().toISOString().slice(0, 10),
          nextBilling: nextDate,
        });
        setCreateFeedback({
          tone: 'ok',
          text: `Live PayPal subscription ${data.subscriptionId} created! Share or open the approval link below.`,
          approveUrl: data.approveUrl,
        });
        onNotify(`Created PayPal subscription ${data.subscriptionId} (${plan.name})`);
        setSubscriberName('');
        setEmail('');
      } else {
        setCreateFeedback({
          tone: 'info',
          text:
            data.reason ||
            'Add PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, and Plan IDs in server secrets to launch live PayPal approval links.',
        });
      }
    } catch {
      setCreateFeedback({ tone: 'error', text: 'Unable to reach PayPal subscription endpoint.' });
    } finally {
      setCreating(false);
    }
  };

  const handleVerifySubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying || !verifyId.trim()) return;
    setVerifying(true);
    setVerifyFeedback(null);
    try {
      const res = await fetch('/api/paypal/subscriptions/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptionId: verifyId.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        live?: boolean;
        subscriptionId?: string;
        status?: string;
        subscriberEmail?: string | null;
        subscriberName?: string | null;
        nextBillingTime?: string | null;
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        setVerifyFeedback({ tone: 'error', text: data.error || `Lookup failed (HTTP ${res.status}).` });
      } else if (data.live && data.subscriptionId) {
        const mappedStatus: PayPalSubscriptionItem['status'] =
          data.status === 'ACTIVE' || data.status === 'SUSPENDED' || data.status === 'CANCELLED'
            ? data.status
            : 'APPROVAL_PENDING';
        const existing = subscriptions.find((s) => s.id === data.subscriptionId);
        if (existing) {
          onUpdateStatus(existing.id, mappedStatus);
        } else {
          onAddSubscription({
            id: data.subscriptionId,
            subscriberName: data.subscriberName || 'PayPal Subscriber',
            email: data.subscriberEmail || 'verified@paypal',
            planId: 'monthly-camper',
            planName: 'Verified PayPal Plan',
            billingCycle: 'month',
            amountNzd: 39,
            status: mappedStatus,
            source: 'paypal-live',
            startedAt: new Date().toISOString().slice(0, 10),
            nextBilling: data.nextBillingTime ? data.nextBillingTime.slice(0, 10) : '—',
          });
        }
        setVerifyFeedback({
          tone: 'ok',
          text: `${data.subscriptionId} verified via PayPal API: ${data.status}${
            data.nextBillingTime ? ` · Next bill ${data.nextBillingTime.slice(0, 10)}` : ''
          }`,
        });
        onNotify(`Verified ${data.subscriptionId}: ${data.status}`);
      } else {
        setVerifyFeedback({
          tone: 'info',
          text: data.reason || 'Configure PayPal credentials in server secrets for live API verification.',
        });
      }
    } catch {
      setVerifyFeedback({ tone: 'error', text: 'Unable to reach PayPal verification endpoint.' });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Live API Status */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-sky-500 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                PayPal Recurring Subscriptions (NZD)
              </h3>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                  ppStatus?.configured
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                }`}
              >
                {ppStatus?.configured ? `LIVE API · ${ppStatus.mode.toUpperCase()}` : 'ENV KEYS NEEDED'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Create recurring billing agreements, verify PayPal <span className="font-mono">I-…</span> subscription IDs, and sync webhook events.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right font-mono tabular-nums">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Est. MRR</div>
              <div className="text-base font-semibold text-emerald-600 dark:text-emerald-400">
                ${mrrNzd.toFixed(0)} <span className="text-[10px] text-slate-400">NZD/mo</span>
              </div>
            </div>
            <div className="hidden text-right font-mono tabular-nums sm:block">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Est. ARR</div>
              <div className="text-base font-semibold text-sky-600 dark:text-sky-400">
                ${arrNzd.toFixed(0)} <span className="text-[10px] text-slate-400">NZD/yr</span>
              </div>
            </div>
            <button
              type="button"
              onClick={loadStatus}
              disabled={loadingStatus}
              aria-label="Refresh PayPal status"
              className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:border-sky-500/50 dark:border-slate-800 dark:bg-[#06090F] dark:text-slate-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 5-Tier Plans Grid */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {plans.map((plan) => {
            const active = selectedPlanId === plan.id;
            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => setSelectedPlanId(plan.id)}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-500/10'
                    : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-[#06090F] dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{plan.name}</div>
                  <div className="font-mono text-sm font-bold text-sky-600 tabular-nums dark:text-sky-400">
                    ${plan.priceNzd}
                    <span className="text-[10px] font-normal text-slate-400">/{plan.billingCycle === 'week' ? 'wk' : 'mo'}</span>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{plan.description}</p>
                <div className="mt-2 font-mono text-[10px] text-slate-400">
                  Plan ID: {plan.paypalPlanIdConfigured ? 'Configured ✓' : 'Not set in env'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Start Subscription + Verify ID side by side */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <form onSubmit={handleCreateSubscription} className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#06090F]">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Start New Subscription</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={subscriberName}
                onChange={(e) => setSubscriberName(e.target.value)}
                placeholder="Subscriber name"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D131F] dark:text-white"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="guest@example.co.nz"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D131F] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={creating || !email.trim()}
              className="w-full rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
            >
              {creating ? 'Creating Billing Agreement…' : `Create PayPal Subscription (${plans.find((p) => p.id === selectedPlanId)?.name})`}
            </button>
            {createFeedback && (
              <div
                className={`space-y-1.5 rounded-lg border px-3 py-2 text-[11px] ${
                  createFeedback.tone === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : createFeedback.tone === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                }`}
              >
                <div className="flex items-start gap-1.5">
                  {createFeedback.tone === 'ok' && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  <span>{createFeedback.text}</span>
                </div>
                {createFeedback.approveUrl && (
                  <a
                    href={createFeedback.approveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    Open PayPal Approval <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </form>

          <form onSubmit={handleVerifySubscription} className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#06090F]">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Verify Existing Subscription ID
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={verifyId}
                onChange={(e) => setVerifyId(e.target.value)}
                placeholder="I-BW452GLLEP1G"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#0D131F] dark:text-white"
              />
              <button
                type="submit"
                disabled={verifying || verifyId.trim().length < 8}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5" />
                {verifying ? 'Checking…' : 'Verify'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Webhook endpoint: <span className="font-mono">/api/paypal/webhook</span> ({ppStatus?.webhookConfigured ? 'signature verification active' : 'set PAYPAL_WEBHOOK_ID to verify signatures'}).
            </p>
            {verifyFeedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-[11px] ${
                  verifyFeedback.tone === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : verifyFeedback.tone === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                }`}
              >
                {verifyFeedback.text}
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Subscriber Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
            Subscriptions ({activeSubs.length} active / {subscriptions.length} total)
          </h4>
          {subscriptions.length > 0 && (
            <button
              type="button"
              onClick={exportSubscriptionsCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Download className="h-3 w-3" />
              Export CSV
            </button>
          )}
        </div>
        {subscriptions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No subscriptions recorded yet. Create or verify a PayPal subscription ID above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Subscriber</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Next Bill</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {subscriptions.map((sub) => (
                  <tr key={sub.id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-sky-600 dark:text-sky-400">{sub.id}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{sub.subscriberName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{sub.email}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">{sub.planName}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      ${sub.amountNzd}/{sub.billingCycle === 'week' ? 'wk' : 'mo'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {sub.nextBilling}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${statusTone(sub.status)}`}>
                        {sub.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      {sub.status !== 'CANCELLED' ? (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(sub.id, 'CANCELLED')}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/35 px-2 py-1 text-[10px] font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                        >
                          <XCircle className="h-3 w-3" /> Cancel
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(sub.id, 'ACTIVE')}
                          className="rounded border border-emerald-500/35 px-2 py-1 text-[10px] font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                        >
                          Reactivate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5-Tier Revenue & Subscriber Forecaster */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#0D131F]">
        {(() => {
          const chartData = plans.map((p) => {
            const count = projectedCounts[p.id] ?? 0;
            const monthlyUnit = p.billingCycle === 'week' ? p.priceNzd * 4.33 : p.priceNzd;
            return {
              id: p.id,
              name: p.name.replace('Monthly ', '').replace('Weekly ', 'Wk '),
              fullName: p.name,
              priceLabel: `$${p.priceNzd}/${p.billingCycle === 'week' ? 'wk' : 'mo'}`,
              count,
              monthlyRev: Math.round(count * monthlyUnit),
            };
          });
          const totalSubs = chartData.reduce((s, d) => s + d.count, 0);
          const projMrr = chartData.reduce((s, d) => s + d.monthlyRev, 0);
          const projArr = projMrr * 12;
          const arpu = totalSubs > 0 ? projMrr / totalSubs : 0;

          return (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    5-Tier Pricing Revenue Forecaster (NZD)
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Adjust expected active subscribers per tier to model monthly recurring revenue (weekly plans normalized ×4.33).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">MRR </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">${projMrr.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">ARR </span>
                    <span className="font-semibold text-sky-600 dark:text-sky-400">${projArr.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">ARPU </span>
                    <span className="font-semibold text-slate-900 dark:text-white">${arpu.toFixed(1)}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.2fr]">
                <div className="space-y-2.5">
                  {chartData.map((row) => (
                    <label key={row.id} className="block text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {row.fullName} <span className="font-mono text-[11px] text-slate-400">{row.priceLabel}</span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          {row.count} subs · ${row.monthlyRev}/mo
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={row.count}
                        onChange={(e) =>
                          setProjectedCounts((prev) => ({ ...prev, [row.id]: Number(e.target.value) }))
                        }
                        className="mt-1 h-1.5 w-full cursor-pointer accent-sky-500"
                      />
                    </label>
                  ))}
                </div>

                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${v}`} />
                      <Tooltip
                        formatter={(value: number) => [`$${value} NZD/mo`, 'Projected']}
                        contentStyle={{
                          backgroundColor: '#0A0F1A',
                          borderColor: '#334155',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#f1f5f9',
                        }}
                      />
                      <Bar dataKey="monthlyRev" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          );
        })()}
      </div>
    </div>
  );
}
