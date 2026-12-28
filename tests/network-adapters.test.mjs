import { describe, expect, test } from "bun:test";
import { NetworkAdapterRegistry } from "../src/network/adapters/registry.ts";
import { validateMacAddress } from "../src/network/adapters/types.ts";

describe("network adapter foundation", () => {
  test("vendors are not reported as integrated until a real adapter is registered", () => {
    const registry = new NetworkAdapterRegistry();
    const availability = registry.availability();
    expect(availability.length).toBeGreaterThan(0);
    expect(availability.every((item) => item.integrated === false)).toBe(true);
    expect(availability.every((item) => item.capabilities.length === 0)).toBe(true);
  });

  test("rejects duplicate vendor registrations", () => {
    const registry = new NetworkAdapterRegistry();
    const adapter = {
      vendor: "openwrt",
      capabilities: new Set(["health.read"]),
      health: async () => ({ state: "offline", checkedAt: new Date().toISOString(), source: "simulated" }),
      listDevices: async () => [],
      listClients: async () => [],
      readMetrics: async () => [],
      executeCommand: async () => ({
        accepted: false,
        executed: false,
        code: "not_configured",
        message: "No live router connection is configured.",
      }),
    };
    registry.register(adapter);
    expect(registry.get("openwrt")).toBe(adapter);
    expect(() => registry.register(adapter)).toThrow("already registered");
  });

  test("validates MAC addresses without accepting malformed values", () => {
    expect(validateMacAddress("AA:BB:CC:DD:EE:FF")).toBe(true);
    expect(validateMacAddress("aa:bb:cc:dd:ee:ff")).toBe(true);
    expect(validateMacAddress("AA:BB:CC:DD:EE")).toBe(false);
    expect(validateMacAddress("not-a-mac")).toBe(false);
  });
});
