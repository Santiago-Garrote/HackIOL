import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse } from "../src/contracts.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";

const app = createApp({ config: loadConfig({}), mcp: new FixtureMcpClient() });

const isMoney = (m: unknown) =>
  !!m && typeof m === "object" && ["ARS", "USD"].includes((m as any).currency) && Number.isFinite((m as any).amount);

describe("backend", () => {
  it("GET /health → 200 { ok: true }", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("POST /recommend → RecommendResponse válido", async () => {
    const res = await app.request("/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as RecommendResponse;

    expect(body.intent.amount).toEqual({ currency: "ARS", amount: 1_000_000 });
    expect(body.intent.termDays).toBe(30);
    expect(Number.isFinite(body.mep)).toBe(true);
    expect(Number.isNaN(Date.parse(body.asOf))).toBe(false);
    expect(typeof body.traceId).toBe("string");
    expect(body.options.length).toBeGreaterThan(0);
    for (const o of body.options) {
      expect(typeof o.id).toBe("string");
      expect(typeof o.kind).toBe("string");
      expect(["bajo", "medio", "alto"]).toContain(o.riskLevel);
      expect(isMoney(o.amount) && isMoney(o.finalAmount) && isMoney(o.netResult) && isMoney(o.fees)).toBe(true);
      expect(["order", "caucion"]).toContain(o.order.type);
      expect(o.traceId).toBe(body.traceId);
    }

    // La traza de la recomendación se puede pedir.
    const trace = await app.request(`/traces/${body.traceId}`);
    expect(trace.status).toBe(200);
  });

  it("POST /recommend sin profile → 400", async () => {
    const res = await app.request("/recommend", { method: "POST", body: JSON.stringify({ text: "hola" }) });
    expect(res.status).toBe(400);
  });
});
