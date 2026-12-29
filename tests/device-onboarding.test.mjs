import { describe, expect, test } from 'bun:test';
import { canRegisterOrganizationDevice, validateDeviceRegistration } from '../src/server/device-onboarding.ts';

const org = '11111111-1111-4111-8111-111111111111';
const site = '22222222-2222-4222-8222-222222222222';
const valid = { organizationId: org, siteId: site, vendor: 'openwrt', displayName: 'Office router', model: 'GL-MT6000' };

describe('safe device onboarding validation', () => {
  test('normalizes a valid device and forces read-only unconfigured defaults', () => {
    expect(validateDeviceRegistration(valid)).toEqual({ ok: true, value: {
      organization_id: org, site_id: site, vendor: 'openwrt', display_name: 'Office router', model: 'GL-MT6000',
      management_mode: 'read_only', connection_state: 'unconfigured', capabilities: [],
    } });
  });
  test('rejects malformed tenant and site identifiers and unknown vendors', () => {
    expect(validateDeviceRegistration({ ...valid, organizationId: 'org-1' })).toEqual({ ok: false, reason: 'invalid_organization' });
    expect(validateDeviceRegistration({ ...valid, siteId: 'site-1' })).toEqual({ ok: false, reason: 'invalid_site' });
    expect(validateDeviceRegistration({ ...valid, vendor: 'made-up' })).toEqual({ ok: false, reason: 'unsupported_vendor' });
  });
  test('rejects empty, oversized and control-character names', () => {
    expect(validateDeviceRegistration({ ...valid, displayName: '  ' })).toEqual({ ok: false, reason: 'invalid_display_name' });
    expect(validateDeviceRegistration({ ...valid, displayName: 'x'.repeat(121) })).toEqual({ ok: false, reason: 'invalid_display_name' });
    expect(validateDeviceRegistration({ ...valid, displayName: 'router\nadmin' })).toEqual({ ok: false, reason: 'invalid_display_name' });
  });
  test('rejects unsafe model strings and ignores caller attempts to enable control', () => {
    expect(validateDeviceRegistration({ ...valid, model: 'm'.repeat(121) })).toEqual({ ok: false, reason: 'invalid_model' });
    expect(validateDeviceRegistration({ ...valid, management_mode: 'approved_control', connection_state: 'online', capabilities: ['qos.write'], password: 'secret' })).toEqual({
      ok: true, value: { organization_id: org, site_id: site, vendor: 'openwrt', display_name: 'Office router', model: 'GL-MT6000',
        management_mode: 'read_only', connection_state: 'unconfigured', capabilities: [] },
    });
  });
  test('only server-verified owner/admin/operator can manage network devices', () => {
    const session = (role) => ({ user: { id: org, email: null }, memberships: [{ organizationId: org, role }] });
    expect(canRegisterOrganizationDevice(session('owner'), org)).toBe(true);
    expect(canRegisterOrganizationDevice(session('admin'), org)).toBe(true);
    expect(canRegisterOrganizationDevice(session('operator'), org)).toBe(true);
    expect(canRegisterOrganizationDevice(session('viewer'), org)).toBe(false);
    expect(canRegisterOrganizationDevice(session('billing'), org)).toBe(false);
    expect(canRegisterOrganizationDevice(null, org)).toBe(false);
  });
});