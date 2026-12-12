import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { FixtureMcpClient } from "../../src/mcp/fixture-client.js";
import type { McpClient } from "../../src/mcp/types.js";
import { HttpError } from "../../src/http-error.js";
import { recommend } from "../../src/recommender/index.js";
import { getTrace } from "../../src/traces/store.js";

/** Fixtures reales; falla si el Recomendador intenta ejecutar algo. */
class GuardedClient implements McpClient {
  calls: string[] = [];
  constructor(
    private readonly inner: McpClient = new FixtureMcpClient(),
    private readonly failing: string[] = [],
  ) {}
  async callTool<T>(name: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push(name);
    if (!/^(get_|simulate_|validate_)/.test(name)) throw new Error(`El Recomendador llamó a ${name}`);
    if (this.failing.includes(name)) throw new Error(`${name} caído`);
    return this.inner.callTool<T>(name, args);
  }
}

describe("recommend (fixtures del 12/12/2026)", () => {
  it("$1.000.000 a 30 días: caución, LECAP y MEP rankeadas, con el traceId en todas", async () => {
    const mcp = new GuardedClient();
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, mcp);

    expect(res.intent).toMatchObject({ amount: { currency: "ARS", amount: 1_000_000 }, termDays: 30 });
    expect(res.mep).toBeCloseTo(1655.04, 2);
    expect(Number.isNaN(Date.parse(res.asOf))).toBe(false);
    expect(res.options.map((o) => o.kind).sort()).toEqual(["caucion", "lecap", "mep"]);
    for (const o of res.options) expect(o.traceId).toBe(res.traceId);
    expect(getTrace(res.traceId)).toBeDefined();

    // Ranking por resultado neto en pesos: el MEP pierde las dos comisiones y queda último.
    expect(res.options.at(-1)!.kind).toBe("mep");
    const nets = res.options.map((o) => (o.finalAmount.currency === "ARS" ? o.finalAmount.amount : o.finalAmount.amount * res.mep) - o.amount.amount);
    expect([...nets].sort((a, b) => b - a)).toEqual(nets);

    // LECAP y MEP con la misma comisión estimada por punta.
    const lecap = res.options.find((o) => o.kind === "lecap")!;
    expect(lecap.fees.amount).toBeCloseTo(1_000_000 - 1_000_000 / 1.005, 2);
  });

  it("si una opción falla, devuelve las demás", async () => {
    const mcp = new GuardedClient(new FixtureMcpClient(), ["get_yield_curve"]);
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, mcp);
    expect(res.options.map((o) => o.kind).sort()).toEqual(["caucion", "mep"]);
  });

  it("si IOL no da cotizaciones, quedan las opciones en pesos y mep = 0", async () => {
    const mcp = new GuardedClient(new FixtureMcpClient(), ["get_asset_quote"]);
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, mcp);
    expect(res.mep).toBe(0);
    expect(res.options.map((o) => o.kind).sort()).toEqual(["caucion", "lecap"]);
  });

  it("si no queda ninguna opción, options vacío con traceId", async () => {
    const failAll = { callTool: async () => Promise.reject(new Error("IOL caído")) };
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, failAll);
    expect(res.options).toEqual([]);
    expect(typeof res.traceId).toBe("string");
  });

  it("si falta el plazo, repregunta con un 422", async () => {
    await expect(recommend({ text: "Tengo $1.000.000", profile: "moderado" }, new GuardedClient())).rejects.toMatchObject({
      status: 422,
    });
    await expect(recommend({ text: "hola", profile: "moderado" }, new GuardedClient())).rejects.toBeInstanceOf(HttpError);
  });

  it("POST /recommend sin plazo → 422 con la repregunta en error", async () => {
    const app = createApp({ config: { ...loadConfig({}), mcpMode: "fixture" }, mcp: new GuardedClient() });
    const res = await app.request("/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Tengo $1.000.000", profile: "moderado" }),
    });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/días/);
  });
});
