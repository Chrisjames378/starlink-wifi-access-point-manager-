import { describe, expect, test } from 'bun:test';
import { getOrganizationAccess, hasOrganizationCapability } from '../src/server/org-permissions.js';

const orgA = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const orgB = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';

function session(role, organizationId = orgA) {
  return { user: { id: 'user-1', email: null }, memberships: [{ organizationId, role }] };
}

describe('SkyLink tenant capability authorization', () => {
  test('allows only the capabilities assigned to a viewer', () => {
    const current = session('viewer');
    expect(hasOrganizationCapability(current, orgA, 'dashboard:read')).toBe(true);
    expect(hasOrganizationCapability(current, orgA, 'network:read')).toBe(true);
    expect(hasOrganizationCapability(current, orgA, 'network:manage')).toBe(false);
    expect(hasOrganizationCapability(current, orgA, 'billing:manage')).toBe(false);
  });

  test('keeps billing and network duties separate', () => {
    expect(hasOrganizationCapability(session('billing'), orgA, 'billing:manage')).toBe(true);
    expect(hasOrganizationCapability(session('billing'), orgA, 'network:manage')).toBe(false);
    expect(hasOrganizationCapability(session('operator'), orgA, 'network:manage')).toBe(true);
    expect(hasOrganizationCapability(session('operator'), orgA, 'billing:manage')).toBe(false);
  });

  test('does not allow a member to cross into another tenant', () => {
    expect(hasOrganizationCapability(session('owner'), orgB, 'dashboard:read')).toBe(false);
  });

  test('fails closed for missing sessions and malformed organization IDs', () => {
    expect(hasOrganizationCapability(null, orgA, 'dashboard:read')).toBe(false);
    expect(hasOrganizationCapability(session('owner'), 'orgA', 'dashboard:read')).toBe(false);
  });

  test('grants owner and admin full organization capabilities', () => {
    for (const role of ['owner', 'admin']) {
      for (const capability of ['dashboard:read', 'network:read', 'network:manage', 'members:manage', 'billing:read', 'billing:manage']) {
        expect(hasOrganizationCapability(session(role), orgA, capability)).toBe(true);
      }
    }
  });
});

describe('SkyLink organization access summary', () => {
  test('returns only the verified membership role and its effective capabilities', () => {
    expect(getOrganizationAccess(session('viewer'), orgA)).toEqual({
      role: 'viewer',
      capabilities: ['dashboard:read', 'network:read'],
    });
  });

  test('does not reveal access for another tenant or malformed IDs', () => {
    expect(getOrganizationAccess(session('owner'), orgB)).toBeNull();
    expect(getOrganizationAccess(session('owner'), 'not-a-uuid')).toBeNull();
    expect(getOrganizationAccess(null, orgA)).toBeNull();
  });
});
