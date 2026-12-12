import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse } from "../src/contracts.js";
import { LiveMcpClient } from "../src/mcp/live-client.js";
import { McpLoginRequiredError } from "../src/mcp/oauth.js";
import { fakeMcp } from "./helpers/fake-mcp.js";
import { GGAL_OPTIONS_CHAIN, PORTFOLIO, RECOMMEND_HANDLERS } from "./helpers/iol-samples.js";

const app = createApp({
  config: loadConfig({}),
  mcp: fakeMcp({ ...RECOMMEND_HANDLERS }),
});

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

describe("rutas de reglas y módulos (#93, #94)", () => {
  const app = createApp({
    config: loadConfig({}),
    mcp: fakeMcp({ get_portfolio: () => PORTFOLIO, get_options_chain: () => GGAL_OPTIONS_CHAIN }),
  });

  it("GET /portfolio devuelve las posiciones con tipo y precio por unidad", async () => {
    const res = await app.request("/portfolio");
    expect(res.status).toBe(200);
    const body = await res.json();
    const ggal = body.positions.find((p: { symbol: string }) => p.symbol === "GGAL");
    expect(ggal).toMatchObject({ assetType: "accion", quantity: 100, price: 4959.09 });
    const lecap = body.positions.find((p: { symbol: string }) => p.symbol === "S29E7");
    expect(lecap.assetType).toBe("letra");
    expect(lecap.averageEntryPrice).toBeCloseTo(1.0817, 3);
  });

  it("GET /options/GGAL/puts devuelve solo puts", async () => {
    const res = await app.request("/options/GGAL/puts");
    const puts = await res.json();
    expect(puts.length).toBeGreaterThan(0);
    expect(puts.every((p: { symbol: string }) => p.symbol.startsWith("GFGV"))).toBe(true);
  });

  it("POST /rules/fire abre una traza de regla que aparece en GET /traces", async () => {
    const res = await app.request("/rules/fire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rule: { id: "ociosa", name: "Plata ociosa a caución", description: "x" },
        profile: "conservador",
        balance: { ars: 1_000_000, usd: 0, asOf: "2026-12-12T15:00:00Z" },
        steps: ["Hay plata ociosa"],
        proposal: { id: "o1", title: "Caución a 1 día", instrument: "caucion" },
      }),
    });
    expect(res.status).toBe(200);
    const { traceId } = await res.json();
    const list = await (await app.request("/traces")).json();
    expect(list.find((t: { id: string }) => t.id === traceId)?.kind).toBe("rule");
  });
});

describe("sin MCP de IOL no hay datos de respaldo", () => {
  const noToken = () => new LiveMcpClient(() => Promise.reject(new McpLoginRequiredError()));

  it("una ruta que usa IOL responde 502 con el motivo y cómo conseguir el token", async () => {
    const app = createApp({ config: loadConfig({}), mcp: noToken() });
    for (const path of ["/portfolio", "/balance", "/market-view"]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(502);
      const { error } = await res.json();
      expect(error, path).toMatch(/npm run login/);
    }
  });

  it("checkMcpConnection avisa al arrancar si no hay token", async () => {
    const { checkMcpConnection } = await import("../src/mcp/index.js");
    const r = await checkMcpConnection(noToken());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/npm run login/);
  });
});
