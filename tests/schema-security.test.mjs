import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const coreSchema = await readFile(
  new URL("../supabase/migrations/20261229000100_skylink_core.sql", import.meta.url),
  "utf8",
);

describe("SkyLink tenant security migration contract", () => {
  const tenantTables = [
    "skylink_organizations",
    "skylink_org_members",
    "skylink_sites",
    "skylink_network_devices",
    "skylink_telemetry",
    "skylink_network_events",
    "skylink_vouchers",
    "skylink_revolut_events",
    "skylink_subscriptions",
    "skylink_audit_log",
  ];

  test("enables row-level security on every tenant and billing table", () => {
    for (const table of tenantTables) {
      expect(coreSchema).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  test("keeps payment event payloads and audit records inaccessible to browser roles", () => {
    expect(coreSchema).toMatch(
      /revoke all on public\\.skylink_revolut_events from anon, authenticated;/,
    );
    expect(coreSchema).toMatch(
      /revoke all on public\\.skylink_audit_log from anon, authenticated;/,
    );
    expect(coreSchema).not.toMatch(
      /create policy[^;]+on public\\.skylink_revolut_events/is,
    );
    expect(coreSchema).not.toMatch(
      /create policy[^;]+on public\\.skylink_audit_log/is,
    );
  });

  test("does not grant browser roles insert, update or delete on operational tables", () => {
    expect(coreSchema).toMatch(
      /revoke insert, update, delete on[\\s\\S]*?public\\.skylink_subscriptions[\\s\\S]*?from anon, authenticated;/,
    );
  });

  test("membership reads are self-scoped and tenant reads require membership", () => {
    expect(coreSchema).toContain('using (user_id = (select auth.uid()));');
    for (const table of [
      "skylink_organizations",
      "skylink_sites",
      "skylink_network_devices",
      "skylink_telemetry",
      "skylink_network_events",
      "skylink_vouchers",
      "skylink_subscriptions",
    ]) {
      expect(coreSchema).toMatch(
        new RegExp(`create policy "[^"]+"\\\\s+on public\\\\.${table} for select to authenticated\\\\s+using \\\\(exists \\\\(`, "i"),
      );
    }
  });

  test("device-to-site ownership is constrained by a composite tenant foreign key", () => {
    expect(coreSchema).toMatch(
      /foreign key \\(organization_id, site_id\\) references public\\.skylink_sites\\(organization_id, id\\)/,
    );
  });

  test("telemetry labels live, cached, estimated and simulated sources distinctly", () => {
    expect(coreSchema).toContain(
      "check (data_source in ('live','cached','estimated','simulated'))",
    );
  });
});

const tenantIntegrity = await readFile(
  new URL("../supabase/migrations/20261229000300_skylink_tenant_integrity.sql", import.meta.url),
  "utf8",
);

describe("SkyLink tenant relationship integrity", () => {
  test("creates the required composite unique device key before adding device foreign keys", () => {
    const uniqueIndex = tenantIntegrity.indexOf("create unique index if not exists skylink_network_devices_org_id_uidx");
    const deviceForeignKey = tenantIntegrity.indexOf("add constraint skylink_telemetry_device_tenant_fkey");
    expect(uniqueIndex).toBeGreaterThanOrEqual(0);
    expect(deviceForeignKey).toBeGreaterThan(uniqueIndex);
    expect(tenantIntegrity).toMatch(
      /on public\\.skylink_network_devices\\(organization_id, id\\);/,
    );
  });

  test("telemetry and network events cannot reference another tenant's devices or sites", () => {
    expect(tenantIntegrity).toMatch(
      /foreign key \\(organization_id, device_id\\)[\\s\\S]*?references public\\.skylink_network_devices\\(organization_id, id\\)/,
    );
    expect(tenantIntegrity).toMatch(
      /foreign key \\(organization_id, site_id\\)[\\s\\S]*?references public\\.skylink_sites\\(organization_id, id\\)/,
    );
    expect(tenantIntegrity).toContain("skylink_network_events_device_tenant_fkey");
    expect(tenantIntegrity).toContain("skylink_network_events_site_tenant_fkey");
  });

  test("vouchers remain attached to sites in their own organisation", () => {
    expect(tenantIntegrity).toMatch(
      /foreign key \\(organization_id, site_id\\)[\\s\\S]*?references public\\.skylink_sites\\(organization_id, id\\)/,
    );
    expect(tenantIntegrity).toContain("skylink_vouchers_site_tenant_fkey");
  });

  test("subscriptions require their user to be a member of the same organisation", () => {
    expect(tenantIntegrity).toMatch(
      /foreign key \\(organization_id, user_id\\)[\\s\\S]*?references public\\.skylink_org_members\\(organization_id, user_id\\)/,
    );
  });
});
