import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';

type RawBodyRequest = Request & { rawBody?: Buffer };

const router = Router();
const API_VERSION = process.env.REVOLUT_API_VERSION?.trim() || '2026-10-06';

function getConfig() {
  const mode = (process.env.REVOLUT_ENV || 'sandbox').trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  const apiKey = (process.env.REVOLUT_MERCHANT_API_KEY || '').trim();
  const signingSecret = (process.env.REVOLUT_WEBHOOK_SIGNING_SECRET || '').trim();
  const checkoutEnabled = process.env.REVOLUT_CHECKOUT_ENABLED === 'true';
  const liveApproved = process.env.REVOLUT_LIVE_PAYMENTS_APPROVED === 'true';
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const eventStoreConfigured = Boolean(supabaseUrl && supabaseServiceRoleKey);
  const baseUrl = mode === 'live'
    ? 'https://merchant.revolut.com'
    : 'https://sandbox-merchant.revolut.com';
  return { mode, apiKey, signingSecret, checkoutEnabled, liveApproved, baseUrl, eventStoreConfigured, supabaseUrl, supabaseServiceRoleKey };
}

function getPlanPriceMinor(planCode: string): number | null {
  const envByPlan: Record<string, string> = {
    daily: 'REVOLUT_PLAN_DAILY_NZD',
    weekly: 'REVOLUT_PLAN_WEEKLY_NZD',
    monthly: 'REVOLUT_PLAN_MONTHLY_NZD',
    six_month: 'REVOLUT_PLAN_SIX_MONTH_NZD',
    yearly: 'REVOLUT_PLAN_YEARLY_NZD',
  };
  const envName = envByPlan[planCode];
  if (!envName) return null;
  const raw = process.env[envName];
  if (!raw) return null;
  const nzd = Number(raw);
  if (!Number.isFinite(nzd) || nzd <= 0 || nzd > 5000) return null;
  return Math.round(nzd * 100);
}

function verifyWebhook(req: RawBodyRequest, secret: string): boolean {
  const timestamp = req.header('Revolut-Request-Timestamp') || '';
  const signatureHeader = req.header('Revolut-Signature') || '';
  const rawBody = req.rawBody;
  if (!timestamp || !/^\d{13}$/.test(timestamp) || !signatureHeader || !rawBody || !secret) return false;

  const timestampMs = Number(timestamp);
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) return false;

  const payloadToSign = `v1.${timestamp}.${rawBody.toString('utf8')}`;
  const expected = createHmac('sha256', secret).update(payloadToSign, 'utf8').digest('hex');
  const candidates = signatureHeader.split(',').map((item) => item.trim());
  return candidates.some((candidate) => {
    const match = /^v1=([a-f0-9]{64})$/i.exec(candidate);
    if (!match) return false;
    const supplied = Buffer.from(match[1], 'hex');
    const computed = Buffer.from(expected, 'hex');
    return supplied.length === computed.length && timingSafeEqual(supplied, computed);
  });
}

router.get('/status', (_req: Request, res: Response) => {
  const config = getConfig();
  res.json({
    provider: 'revolut',
    environment: config.mode,
    configured: Boolean(config.apiKey && config.signingSecret),
    checkoutEnabled: config.checkoutEnabled && (config.mode === 'sandbox' || config.liveApproved),
    livePaymentsApproved: config.mode === 'live' && config.liveApproved,
    durableWebhookProcessing: config.eventStoreConfigured,
    note: config.eventStoreConfigured
      ? 'Verified webhook events can be durably recorded. Subscription entitlements still require reconciliation.'
      : 'Payment events are not yet connected to the durable Supabase event store; entitlements remain disabled.',
  });
});

router.post('/orders', async (req: Request, res: Response) => {
  const config = getConfig();
  if (!config.checkoutEnabled || (config.mode === 'live' && !config.liveApproved)) {
    res.status(503).json({ error: 'revolut_checkout_disabled', mode: config.mode });
    return;
  }
  if (!config.apiKey) {
    res.status(503).json({ error: 'revolut_api_key_not_configured' });
    return;
  }

  const planCode = typeof req.body?.planCode === 'string' ? req.body.planCode : '';
  const amount = getPlanPriceMinor(planCode);
  if (!amount) {
    res.status(400).json({ error: 'invalid_or_unconfigured_plan' });
    return;
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    res.status(400).json({ error: 'invalid_customer_email' });
    return;
  }

  const appUrl = (process.env.APP_URL || '').trim();
  let redirectUrl: string | undefined;
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol === 'https:') redirectUrl = new URL('/payment/return', parsed).toString();
  } catch {
    // A redirect URL is optional in sandbox; do not trust client-supplied URLs.
  }

  const reference = `SKYLINK-${randomUUID()}`;
  try {
    const response = await fetch(`${config.baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Revolut-Api-Version': API_VERSION,
      },
      body: JSON.stringify({
        amount,
        currency: 'NZD',
        description: `SkyLink ${planCode.replace('_', ' ')} access`,
        merchant_order_data: { reference },
        ...(email ? { customer: { email } } : {}),
        ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const payload = await response.json().catch(() => ({})) as {
      id?: string; token?: string; checkout_url?: string; state?: string;
    };
    if (!response.ok || !payload.checkout_url || !payload.id) {
      res.status(502).json({ error: 'revolut_order_creation_failed', providerStatus: response.status });
      return;
    }
    res.status(201).json({
      provider: 'revolut',
      orderId: payload.id,
      checkoutUrl: payload.checkout_url,
      state: payload.state || 'pending',
      reference,
      planCode,
      amountMinor: amount,
      currency: 'NZD',
      mode: config.mode,
      entitlementActivated: false,
      note: 'Checkout created. Access is not activated until a verified event is durably recorded and reconciled.',
    });
  } catch {
    res.status(502).json({ error: 'revolut_unavailable' });
  }
});

async function persistVerifiedEvent(event: Record<string, unknown>, rawBody: Buffer): Promise<'inserted' | 'duplicate'> {
  const config = getConfig();
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('payment_event_store_not_configured');
  }

  const suppliedEventId = typeof event.id === 'string' ? event.id : typeof event.event_id === 'string' ? event.event_id : '';
  // Revolut Merchant order webhooks identify the event by event + order_id and
  // do not include a universal event ID. Hash the parsed signed payload as
  // a stable idempotency key when the provider omits one.
  const eventId = suppliedEventId;
  const safeEventId = eventId || createHash('sha256').update(rawBody).digest('hex');
  if (safeEventId.length > 200) throw new Error('invalid_provider_event_id');

  const eventType = typeof event.event === 'string'
    ? event.event
    : typeof event.type === 'string'
      ? event.type
      : 'unknown';
  const resource = event.order_id ?? event.resource_id ?? (event.order && typeof event.order === 'object'
    ? (event.order as Record<string, unknown>).id
    : undefined);
  const resourceId = typeof resource === 'string' ? resource.slice(0, 200) : null;

  const response = await fetch(
    `${config.supabaseUrl}/rest/v1/skylink_revolut_events?on_conflict=provider_event_id`,
    {
      method: 'POST',
      headers: {
        apikey: config.supabaseServiceRoleKey,
        Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify({
        provider_event_id: safeEventId,
        event_type: eventType.slice(0, 120),
        resource_id: resourceId,
        verification_status: 'verified',
        processing_status: 'received',
        payload: event,
      }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error(`payment_event_store_http_${response.status}`);
  return response.status === 201 ? 'inserted' : 'duplicate';
}

router.post('/webhook', async (req: RawBodyRequest, res: Response) => {
  const config = getConfig();
  if (!config.signingSecret || !verifyWebhook(req, config.signingSecret)) {
    res.status(401).json({ error: 'invalid_revolut_webhook_signature' });
    return;
  }
  if (!config.eventStoreConfigured) {
    res.status(503).json({
      error: 'payment_event_store_not_configured',
      verified: true,
      processed: false,
      entitlementActivated: false,
    });
    return;
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ error: 'invalid_webhook_payload' });
    return;
  }

  try {
    const result = await persistVerifiedEvent(req.body as Record<string, unknown>, req.rawBody as Buffer);
    res.status(200).json({
      received: true,
      verified: true,
      persisted: true,
      duplicate: result === 'duplicate',
      processed: false,
      entitlementActivated: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    if (message === 'invalid_provider_event_id') {
      res.status(400).json({ error: 'missing_provider_event_id' });
      return;
    }
    res.status(503).json({
      error: 'payment_event_persistence_failed',
      verified: true,
      processed: false,
      entitlementActivated: false,
    });
  }
});

export { router as revolutRouter };
