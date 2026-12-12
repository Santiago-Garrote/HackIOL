import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { StressResponse, Trace } from "../src/contracts.js";
import type { McpClient } from "../src/mcp/types.js";
import { PASO_2019, discoverAs, withAssetInfo, fakeIolMcp, seedOptions } from "./stress-fakes.js";

// La búsqueda del antecedente es falsa (devuelve PASO 2019) y `get_asset_info` sale de stress-fakes: sin red.
const app = createApp({ config: loadConfig({}), mcp: withAssetInfo(), discover: discoverAs(PASO_2019) });

beforeAll(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterAll(() => vi.unstubAllEnvs());

const post = (a: typeof app, path: string, body: unknown) =>
  a.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("POST /stress (#54, #55)", () => {
  it("titular conocido → análogo, impactos de la cartera y traza completa", async () => {
    const res = await post(app, "/stress", { headline: "Sorpresa electoral en las PASO: se dispara el riesgo país", profile: "moderado" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.noPrecedent).toBe(false);
    expect(body.analog?.id).toBe(PASO_2019.id);
    expect(body.impacts.length).toBe(6);
    expect(body.portfolioValue?.amount).toBeGreaterThan(0);
    expect(body.total.pct).toBeLessThan(0);
    expect(typeof body.traceId).toBe("string");

    const trace = (await (await app.request(`/traces/${body.traceId}`)).json()) as Trace;
    expect(trace.kind).toBe("stress");
    const kinds = trace.steps.map((s) => s.step);
    for (const k of ["trigger", "reasoning", "data", "alternatives", "decision"]) expect(kinds).toContain(k);
    const data = trace.steps.find((s) => s.step === "data")!.detail as { tools: string[]; window: unknown };
    expect(data.tools).toEqual(expect.arrayContaining(["get_portfolio", "get_price_history"]));
    expect(data.window).toEqual({ from: "2019-08-09", to: "2019-08-30" });
  });

  it("titular sin precedente → noPrecedent con motivo, sin análogo ni impactos", async () => {
    const none = createApp({
      config: loadConfig({}),
      mcp: fakeIolMcp(),
      discover: async () => ({ crisis: null, reason: "No se encontró un antecedente histórico parecido a este titular", cause: "sin-antecedente" }),
    });
    const res = await post(none, "/stress", { headline: "Messi gana otro Balón de Oro", profile: "moderado" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.noPrecedent).toBe(true);
    expect(body.analog).toBeNull();
    expect(body.impacts).toEqual([]);
    expect(body.total.amount.amount).toBe(0);
    expect(body.noPrecedentReason).toMatch(/^No se encontró/);
    expect(typeof body.traceId).toBe("string");
  });

  it("con optionIds estresa las opciones del Recomendador (#53)", async () => {
    const rec = seedOptions("trace-rec-route");
    const ids = rec.options.map((o) => o.id);
    expect(ids.length).toBeGreaterThan(0);
    const res = await post(app, "/stress", { headline: "Sorpresa electoral en las PASO: se dispara el riesgo país", profile: "moderado", optionIds: ids });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.impacts.length).toBe(ids.length);
    expect(body.portfolioValue?.amount).toBeCloseTo(rec.options.reduce((a, o) => a + o.amount.amount, 0), 0);
    const mep = rec.options.find((o) => o.kind === "mep");
    if (mep) {
      const i = body.impacts.find((x) => x.label.startsWith(mep.title))!;
      expect(i.shockPct).toBeGreaterThan(0);
      expect(i.proxy).toBe(true);
    }
    for (const o of rec.options.filter((x) => x.kind === "caucion" || x.kind === "lecap")) {
      // Sin historia propia: el peso medido con el dólar implícito, que en las PASO 2019 subió → pierde.
      const i = body.impacts.find((x) => x.label.startsWith(o.title))!;
      expect(i.shockPct).toBeLessThan(0);
      expect(i.proxy).toBe(true);
    }
    const trace = (await (await app.request(`/traces/${body.traceId}`)).json()) as Trace;
    expect(trace.links).toContain(rec.traceId);
  });

  it("optionId desconocido → 404", async () => {
    const res = await post(app, "/stress", { headline: "PASO", profile: "moderado", optionIds: ["nope"] });
    expect(res.status).toBe(404);
  });

  it("error del MCP → 502", async () => {
    const broken: McpClient = { callTool: async () => { throw new Error("IOL caído"); } };
    const bad = createApp({ config: loadConfig({}), mcp: broken, discover: discoverAs(PASO_2019) });
    const res = await post(bad, "/stress", { headline: "Sorpresa electoral en las PASO: se dispara el riesgo país", profile: "moderado" });
    expect(res.status).toBe(502);
  });
});
