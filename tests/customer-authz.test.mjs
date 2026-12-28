import { describe, expect, test } from 'bun:test';
import { hasOrganizationPermission } from '../src/server/customer-authz.js';

const organizationA = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const organizationB = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';

function session(role) {
  return {
    user: { id: '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3', email: null },
    memberships: [{ organizationId: organizationA, role }],
  };
}

describe('SkyLink organization permission policy', () => {
  test('read access is available to every recognized membership role', () => {
    for (const role of ['owner', 'admin', 'operator', 'viewer', 'billing']) {
      expect(hasOrganizationPermission(session(role), organizationA, 'read')).toBe(true);
    }
  });

  test('operational access excludes viewer and billing-only roles', () => {
    expect(hasOrganizationPermission(session('operator'), organizationA, 'operate')).toBe(true);
    expect(hasOrganizationPermission(session('viewer'), organizationA, 'operate')).toBe(false);
    expect(hasOrganizationPermission(session('billing'), organizationA, 'operate')).toBe(false);
  });

  test('administration, billing and owner permissions are distinct', () => {
    expect(hasOrganizationPermission(session('admin'), organizationA, 'manage')).toBe(true);
    expect(hasOrganizationPermission(session('operator'), organizationA, 'manage')).toBe(false);
    expect(hasOrganizationPermission(session('billing'), organizationA, 'billing')).toBe(true);
    expect(hasOrganizationPermission(session('operator'), organizationA, 'billing')).toBe(false);
    expect(hasOrganizationPermission(session('admin'), organizationA, 'owner')).toBe(false);
    expect(hasOrganizationPermission(session('owner'), organizationA, 'owner')).toBe(true);
  });

  test('membership in another tenant never grants access', () => {
    expect(hasOrganizationPermission(session('owner'), organizationB, 'read')).toBe(false);
  });

  test('missing sessions and malformed organization IDs fail closed', () => {
    expect(hasOrganizationPermission(null, organizationA, 'read')).toBe(false);
    expect(hasOrganizationPermission(session('owner'), 'not-a-uuid', 'read')).toBe(false);
  });
});
