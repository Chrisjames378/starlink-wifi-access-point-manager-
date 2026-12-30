import { afterEach, describe, expect, test } from "bun:test";
import express from "express";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { revolutRouter } from "../src/server/revolut.ts";

const ENV_KEYS = [
  "REVOLUT_ENV",
  "REVOLUT_MERCHANT_API_KEY",
  "REVOLUT_WEBHOOK_SIGNING_SECRET",
  "REVOLUT_CHECKOUT_ENABLED",
  "REVOLUT_LIVE_PAYMENTS_APPROVED",
  "REVOLUT_PLAN_DAILY_NZD",
  "REVOLUT_PLAN_WEEKLY_NZD",
  "REVOLUT_PLAN_MONTHLY_NZD",
  "REVOLUT_PLAN_SIX_MONTH_NZD",
  "REVOLUT_PLAN_YEARLY_NZD",
  "APP_URL",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function makeServer() {
  const app = express();
  app.use(express.json({
    verify: (req, _res, buffer) => {
      req.rawBody = Buffer.from(buffer);
    },
  }));
  app.use("/api/revolut", revolutRouter);
  const server = createServer(app);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("Test server did not bind"));
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done, fail) => server.close((error) => error ? fail(error) : done())),
      });
    });
  });
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("Revolut safety gates", () => {
  test("status never reports durable webhook processing before persistence exists", async () => {
    delete process.env.REVOLUT_MERCHANT_API_KEY;
    delete process.env.REVOLUT_WEBHOOK_SIGNING_SECRET;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.REVOLUT_CHECKOUT_ENABLED = "false";
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/status`);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.provider).toBe("revolut");
      expect(body.environment).toBe("sandbox");
      expect(body.configured).toBe(false);
      expect(body.checkoutEnabled).toBe(false);
      expect(body.durableWebhookProcessing).toBe(false);
    } finally {
      await server.close();
    }
  });

  test("checkout is disabled by default", async () => {
    delete process.env.REVOLUT_CHECKOUT_ENABLED;
    process.env.REVOLUT_ENV = "sandbox";
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planCode: "monthly", amount: 1, email: "customer@example.com" }),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: "revolut_checkout_disabled" });
    } finally {
      await server.close();
    }
  });

  test("live checkout requires explicit owner approval", async () => {
    process.env.REVOLUT_ENV = "live";
    process.env.REVOLUT_CHECKOUT_ENABLED = "true";
    process.env.REVOLUT_LIVE_PAYMENTS_APPROVED = "false";
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planCode: "monthly" }),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: "revolut_checkout_disabled", mode: "live" });
    } finally {
      await server.close();
    }
  });

  test("unknown or unconfigured plan is rejected before contacting Revolut", async () => {
    process.env.REVOLUT_ENV = "sandbox";
    process.env.REVOLUT_CHECKOUT_ENABLED = "true";
    process.env.REVOLUT_MERCHANT_API_KEY = "test-key";
    delete process.env.REVOLUT_PLAN_MONTHLY_NZD;
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planCode: "monthly", amount: 1 }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_or_unconfigured_plan" });
    } finally {
      await server.close();
    }
  });

  test("verified webhook is not acknowledged when durable storage is unavailable", async () => {
    const secret = "test-secret";
    process.env.REVOLUT_WEBHOOK_SIGNING_SECRET = secret;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const body = JSON.stringify({ id: "evt_test_123", event: "ORDER_COMPLETED" });
    const timestamp = String(Date.now());
    const signature = createHmac("sha256", secret).update(`v1.${timestamp}.${body}`).digest("hex");
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Revolut-Request-Timestamp": timestamp,
          "Revolut-Signature": `v1=${signature}`,
        },
        body,
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: "payment_event_store_not_configured",
        verified: true,
        entitlementActivated: false,
      });
    } finally {
      await server.close();
    }
  });


  test("official Merchant order webhook shape is accepted without a provider event ID", async () => {
    const secret = "test-secret";
    process.env.REVOLUT_WEBHOOK_SIGNING_SECRET = secret;
    process.env.SUPABASE_URL = "https://skylink-test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
    const body = JSON.stringify({
      event: "ORDER_COMPLETED",
      order_id: "6634c172-3398-ac93-aee9-50de0282e3ac",
      merchant_order_ext_ref: "SKYLINK-test",
    });
    const timestamp = String(Date.now());
    const signature = createHmac("sha256", secret).update(`v1.${timestamp}.${body}`).digest("hex");
    const originalFetch = globalThis.fetch;
    let storedRow;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes("/rest/v1/skylink_revolut_events?on_conflict=provider_event_id")) {
        storedRow = JSON.parse(init.body);
        return new Response(null, { status: 201 });
      }
      return originalFetch(url, init);
    };
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Revolut-Request-Timestamp": timestamp,
          "Revolut-Signature": `v1=${signature}`,
        },
        body,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        received: true,
        verified: true,
        persisted: true,
        processed: false,
        entitlementActivated: false,
      });
      expect(storedRow).toMatchObject({
        event_type: "ORDER_COMPLETED",
        resource_id: "6634c172-3398-ac93-aee9-50de0282e3ac",
        verification_status: "verified",
        processing_status: "received",
      });
      expect(storedRow.provider_event_id).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      globalThis.fetch = originalFetch;
      await server.close();
    }
  });

  test("webhook rejects missing or invalid signature", async () => {
    process.env.REVOLUT_WEBHOOK_SIGNING_SECRET = "test-secret";
    const server = await makeServer();
    try {
      const response = await fetch(`${server.baseUrl}/api/revolut/webhook`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event: "ORDER_COMPLETED" }),
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: "invalid_revolut_webhook_signature" });
    } finally {
      await server.close();
    }
  });
});
