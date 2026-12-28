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
      /revoke all on public\.skylink_revolut_events from anon, authenticated;/,
    );
    expect(coreSchema).toMatch(
      /revoke all on public\.skylink_audit_log from anon, authenticated;/,
    );
    expect(coreSchema).not.toMatch(
      /create policy[^;]+on public\.skylink_revolut_events/is,
    );
    expect(coreSchema).not.toMatch(
      /create policy[^;]+on public\.skylink_audit_log/is,
    );
  });

  test("does not grant browser roles insert, update or delete on operational tables", () => {
    expect(coreSchema).toMatch(
      /revoke insert, update, delete on[\s\S]*?public\.skylink_subscriptions[\s\S]*?from anon, authenticated;/,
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
        new RegExp(`create policy "[^"]+"\\s+on public\\.${table} for select to authenticated\\s+using \\(exists \\(`, "i"),
      );
    }
  });

  test("device-to-site ownership is constrained by a composite tenant foreign key", () => {
    expect(coreSchema).toMatch(
      /foreign key \(organization_id, site_id\) references public\.skylink_sites\(organization_id, id\)/,
    );
  });

  test("telemetry labels live, cached, estimated and simulated sources distinctly", () => {
    expect(coreSchema).toContain(
      "check (data_source in ('live','cached','estimated','simulated'))",
    );
  });
});
