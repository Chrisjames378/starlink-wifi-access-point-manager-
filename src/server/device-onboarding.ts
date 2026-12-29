import type { CustomerSession } from './customer-auth.js';
import { hasOrganizationCapability } from './org-permissions.js';
import type { NetworkVendor } from '../network/adapters/types.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VENDORS = new Set<NetworkVendor>([
  'starlink', 'openwrt', 'mikrotik', 'unifi', 'omada', 'cisco', 'aruba',
  'ruckus', 'cambium', 'grandstream', 'glinet', 'pfsense', 'opnsense', 'other',
]);

export interface DeviceRegistrationInput {
  organizationId: string;
  siteId: string;
  vendor: NetworkVendor;
  displayName: string;
  model?: string;
}

export interface NormalizedDeviceRegistration {
  organization_id: string;
  site_id: string;
  vendor: NetworkVendor;
  display_name: string;
  model: string | null;
  management_mode: 'read_only';
  connection_state: 'unconfigured';
  capabilities: never[];
}

export type DeviceRegistrationResult =
  | { ok: true; value: NormalizedDeviceRegistration }
  | { ok: false; reason: 'invalid_organization' | 'invalid_site' | 'unsupported_vendor' | 'invalid_display_name' | 'invalid_model' };

/** Validate an onboarding payload and force safe, unconfigured defaults. */
export function validateDeviceRegistration(input: unknown): DeviceRegistrationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'invalid_organization' };
  const value = input as Record<string, unknown>;
  if (typeof value.organizationId !== 'string' || !UUID_PATTERN.test(value.organizationId)) {
    return { ok: false, reason: 'invalid_organization' };
  }
  if (typeof value.siteId !== 'string' || !UUID_PATTERN.test(value.siteId)) return { ok: false, reason: 'invalid_site' };
  if (typeof value.vendor !== 'string' || !VENDORS.has(value.vendor as NetworkVendor)) return { ok: false, reason: 'unsupported_vendor' };
  if (typeof value.displayName !== 'string' || !value.displayName.trim() || value.displayName.trim().length > 120
    || /[\u0000-\u001f\u007f]/.test(value.displayName)) return { ok: false, reason: 'invalid_display_name' };
  if (value.model !== undefined && value.model !== null && (typeof value.model !== 'string'
    || value.model.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(value.model))) {
    return { ok: false, reason: 'invalid_model' };
  }
  return {
    ok: true,
    value: {
      organization_id: value.organizationId.toLowerCase(),
      site_id: value.siteId.toLowerCase(),
      vendor: value.vendor as NetworkVendor,
      display_name: value.displayName.trim(),
      model: typeof value.model === 'string' && value.model.trim() ? value.model.trim() : null,
      management_mode: 'read_only',
      connection_state: 'unconfigured',
      capabilities: [],
    },
  };
}

/** Authorization must use a session resolved by Supabase Auth, never client-supplied roles. */
export function canRegisterOrganizationDevice(session: CustomerSession | null, organizationId: string): boolean {
  return hasOrganizationCapability(session, organizationId, 'network:manage');
}