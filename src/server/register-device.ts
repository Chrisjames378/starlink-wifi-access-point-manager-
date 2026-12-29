import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { hasOrganizationCapability } from './org-permissions.js';
import { validateDeviceRegistration } from './device-onboarding.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DeviceRegistrationOutcome =
  | { ok: true; deviceId: string; created: boolean }
  | { ok: false; reason: 'permission_denied' | 'invalid_input' | 'not_configured' | 'database_unavailable' | 'idempotency_conflict' | 'invalid_database_response' };

export async function registerOrganizationDevice(
  session: CustomerSession, input: unknown, requestId: string, config: CustomerAuthConfig, fetcher: typeof fetch = fetch,
): Promise<DeviceRegistrationOutcome> {
  const validation = validateDeviceRegistration(input);
  if (!validation.ok) return { ok: false, reason: 'invalid_input' };
  const value = validation.value;
  if (!hasOrganizationCapability(session, value.organization_id, 'network:manage')) return { ok: false, reason: 'permission_denied' };
  if (!UUID_PATTERN.test(requestId)) return { ok: false, reason: 'invalid_input' };
  if (!config.supabaseUrl || !config.serviceRoleKey) return { ok: false, reason: 'not_configured' };
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { return { ok: false, reason: 'not_configured' }; }
  if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    return { ok: false, reason: 'not_configured' };
  }
  const url = new URL('/rest/v1/rpc/skylink_register_network_device', baseUrl);
  let response: Response;
  try {
    response = await fetcher(url.toString(), {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        p_organization_id: value.organization_id,
        p_site_id: value.site_id,
        p_vendor: value.vendor,
        p_display_name: value.display_name,
        p_model: value.model,
        p_actor_user_id: session.user.id,
        p_request_id: requestId.toLowerCase(),
      }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch { return { ok: false, reason: 'database_unavailable' }; }
  if (!response.ok) {
    try {
      const errorBody: unknown = await response.json();
      if (errorBody && typeof errorBody === 'object' && !Array.isArray(errorBody)
        && typeof (errorBody as Record<string, unknown>).message === 'string'
        && ((errorBody as Record<string, unknown>).message as string).includes('registration_idempotency_key_reused')) {
        return { ok: false, reason: 'idempotency_conflict' };
      }
    } catch { /* Keep provider errors opaque. */ }
    return { ok: false, reason: 'database_unavailable' };
  }
  let result: unknown;
  try { result = await response.json(); } catch { return { ok: false, reason: 'invalid_database_response' }; }
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { ok: false, reason: 'invalid_database_response' };
  const row = result as Record<string, unknown>;
  if (typeof row.device_id !== 'string' || !UUID_PATTERN.test(row.device_id) || typeof row.created !== 'boolean') {
    return { ok: false, reason: 'invalid_database_response' };
  }
  return { ok: true, deviceId: row.device_id, created: row.created };
}