import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { FixtureMcpClient } from "../../src/mcp/fixture-client.js";
import { unitFixtures } from "../unit-fixtures.js";
import type { McpClient } from "../../src/mcp/types.js";
import { HttpError } from "../../src/http-error.js";
import { recommend } from "../../src/recommender/index.js";
import { getTrace } from "../../src/traces/store.js";

/** Fixtures reales; falla si el Recomendador intenta ejecutar algo. */
class GuardedClient implements McpClient {
  calls: string[] = [];
  constructor(
    private readonly inner: McpClient = unitFixtures(),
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
    const mcp = new GuardedClient(unitFixtures(), ["get_yield_curve"]);
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, mcp);
    expect(res.options.map((o) => o.kind).sort()).toEqual(["caucion", "mep"]);
  });

  it("si IOL no da cotizaciones, quedan las opciones en pesos y mep = 0", async () => {
    const mcp = new GuardedClient(unitFixtures(), ["get_asset_quote"]);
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

describe("traza de la recomendación (#48)", () => {
  it("trigger, data por cada tool, validation, alternatives y decision", async () => {
    const mcp = new GuardedClient();
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, mcp);
    const steps = getTrace(res.traceId)!.steps;
    const kinds = steps.map((s) => s.step);

    expect(kinds[0]).toBe("trigger");
    expect(steps[0].detail).toMatchObject({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" });

    // Cada tool llamada deja un paso con la tool, los argumentos y la hora.
    const toolSteps = steps.filter((s) => (s.detail as { tool?: string } | undefined)?.tool);
    expect(toolSteps.map((s) => (s.detail as { tool: string }).tool).sort()).toEqual([...mcp.calls].sort());
    for (const s of toolSteps) {
      const d = s.detail as { args: unknown; calledAt: string };
      expect(d.args).toBeDefined();
      expect(Number.isNaN(Date.parse(d.calledAt))).toBe(false);
    }
    const validations = steps.filter((s) => s.step === "validation");
    expect(validations.map((s) => (s.detail as { tool: string }).tool).sort()).toEqual([
      "validate_caucion",
      "validate_order",
      "validate_order",
    ]);
    expect(validations.every((s) => (s.detail as { fees: unknown }).fees)).toBe(true);

    const alternatives = [...steps].reverse().find((s) => s.step === "alternatives")!;
    expect((alternatives.detail as { compared: unknown[] }).compared).toHaveLength(3);

    const decision = steps.at(-1)!;
    expect(decision.step).toBe("decision");
    expect((decision.detail as { optionId: string }).optionId).toBe(res.options[0].id);
    expect(decision.summary).toContain(res.options[0].title);
  });

  it("los descartes van con su motivo", async () => {
    const res = await recommend({ text: "Tengo $100.000 para 7 días", profile: "moderado" }, new GuardedClient(unitFixtures(), ["get_yield_curve"]));
    const alt = [...getTrace(res.traceId)!.steps].reverse().find((s) => s.step === "alternatives")!;
    expect((alt.detail as { discarded: Array<{ option: string; reason: string }> }).discarded).toContainEqual(
      { option: "LECAP", reason: "no se pudo armar la opción" },
    );
  });

  it("el MCP envuelto rechaza tools que no son de lectura", async () => {
    const { tracedMcp } = await import("../../src/recommender/traced-mcp.js");
    const inner = new GuardedClient();
    await expect(tracedMcp(inner, "t").callTool("place_order", {})).rejects.toThrow(/no puede llamar/);
    await expect(tracedMcp(inner, "t").callTool("accept_ddjj", {})).rejects.toThrow(/no puede llamar/);
    expect(inner.calls).toEqual([]);
  });
});

describe("fromTraceId (#87)", () => {
  it("POST /recommend con fromTraceId: la nueva traza la enlaza", async () => {
    const app = createApp({ config: { ...loadConfig({}), mcpMode: "fixture" }, mcp: new GuardedClient() });
    const res = await app.request("/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Tengo $1.000.000 para 30 días", profile: "moderado", fromTraceId: "trace-stress-1" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { traceId: string };
    expect(getTrace(body.traceId)!.links).toEqual(["trace-stress-1"]);
  });

  it("sin fromTraceId, sin links", async () => {
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, new GuardedClient());
    expect(getTrace(res.traceId)!.links).toEqual([]);
  });
});
