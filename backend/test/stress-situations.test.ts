import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { StressResponse, Trace } from "../src/contracts.js";
import { HttpError } from "../src/http-error.js";
import { stressRoutes } from "../src/routes/stress.js";
import type { StressTarget } from "../src/stress/apply.js";
import { forgetLocalCrises, getCrisis } from "../src/stress/crises.js";
import { clearDiscoveryCache, discoverSituations, NO_AI_REASON, type SituationsResult } from "../src/stress/discover.js";
import { resolveScope } from "../src/stress/scope.js";
import { InMemoryTraceLogger } from "../src/traces/index.js";
import { getTrace } from "../src/traces/store.js";
import { FIXTURE_CRISES, withAssetInfo } from "./stress-fakes.js";

const TODAY = new Date("2026-12-12T12:00:00Z");

function fakeFetch(json: unknown): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({ content: [{ type: "text", text: "```json\n" + JSON.stringify(json) + "\n```", citations: [{ url: "https://example.com/x" }] }] }),
      { status: 200 },
    )) as typeof fetch;
}

const sit = (id: string, date: string, from: string, to: string, tone: string) => ({
  id,
  name: `Situación ${id}`,
  date,
  window: { from, to },
  summary: "algo",
  tone,
  reason: "se parece",
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => {
  clearDiscoveryCache();
  forgetLocalCrises();
  vi.unstubAllEnvs();
});

describe("discoverSituations", () => {
  it("valida cada situación, descarta inválidas y duplicadas, guarda tono y alcance", async () => {
    const r = await discoverSituations("Default de la deuda", {
      apiKey: "k",
      today: TODAY,
      fetchImpl: fakeFetch({
        situations: [
          sit("default-2020", "2020-04-22", "2020-04-10", "2020-05-29", "negativa"),
          sit("futuro", "2030-01-01", "2029-12-20", "2030-01-20", "negativa"),
          sit("default-2020-bis", "2020-05-01", "2020-04-20", "2020-05-20", "negativa"),
          sit("canje-2020", "2020-08-04", "2020-07-27", "2020-09-04", "positiva"),
          sit("raro", "2016-04-19", "2016-04-11", "2016-05-20", "inventado"),
          sit("cuarta", "2018-04-27", "2018-04-26", "2018-05-30", "negativa"),
        ],
        scope: { assetClasses: ["bono_usd"], symbols: [], reason: "Habla de deuda" },
      }),
    });
    if (!r.crisis) throw new Error("esperaba situaciones");
    if (!("situations" in r)) throw new Error("esperaba situaciones");
    expect(r.situations.map((s) => s.crisis.id)).toEqual(["web-default-2020", "web-canje-2020", "web-raro"]);
    expect(r.situations.map((s) => s.tone)).toEqual(["negativa", "positiva", "mixta"]);
    expect(r.crisis.id).toBe("web-default-2020");
    expect(r.scope).toMatchObject({ assetClasses: ["bono_usd"] });
    expect(getCrisis("web-canje-2020")?.tone).toBe("positiva");
  });

  it("recorta summary y reason largos a una línea", async () => {
    const long = "Pasó algo muy largo que la IA contó con lujo de detalles, fuentes y fechas repetidas, mucho más de lo que entra en una tarjeta chica.";
    const r = await discoverSituations("Algo largo", {
      apiKey: "k",
      today: TODAY,
      fetchImpl: fakeFetch({ situations: [{ ...sit("larga", "2020-04-22", "2020-04-10", "2020-05-29", "negativa"), summary: long, reason: long }] }),
    });
    if (!r.crisis || !("situations" in r)) throw new Error("esperaba situaciones");
    const [s] = r.situations;
    expect(s.crisis.summary.length).toBeLessThanOrEqual(90);
    expect(s.reason.length).toBeLessThanOrEqual(90);
    expect(s.crisis.summary.endsWith("…")).toBe(true);
  });

  it("sin IA → sin-ia; sin situaciones válidas → sin-antecedente", async () => {
    expect(await discoverSituations("Algo", { apiKey: "" })).toEqual({ crisis: null, reason: NO_AI_REASON, cause: "sin-ia" });
    const none = await discoverSituations("Otra", { apiKey: "k", today: TODAY, fetchImpl: fakeFetch({ situations: [], reason: "Nada" }) });
    expect(none).toMatchObject({ crisis: null, cause: "sin-antecedente" });
  });
});

describe("resolveScope", () => {
  const targets: StressTarget[] = [
    { label: "GGAL", symbol: "GGAL", assetClass: "accion", value: 100 },
    { label: "AL30", symbol: "AL30", assetClass: "bono_usd", value: 100 },
    { label: "S29E7", symbol: "S29E7", assetClass: "pesos", value: 100 },
  ];

  it("deuda → solo bonos; símbolo desconocido se ignora", () => {
    const r = resolveScope({ assetClasses: ["bono_usd", "cripto"], symbols: ["S29E7", "NOPE"], reason: "Deuda" }, targets, "todo");
    expect(r.scope).toMatchObject({ kind: "parcial", assetClasses: ["bono_usd"], symbols: ["S29E7"], excluded: 1, reason: "Deuda" });
    expect(r.targets.map((t) => t.symbol)).toEqual(["AL30", "S29E7"]);
    expect(r.ignored).toEqual({ assetClasses: ["cripto"], symbols: ["NOPE"] });
  });

  it("filtro que deja 0 filas → todo con el motivo", () => {
    const r = resolveScope({ assetClasses: ["cedear"], symbols: ["YPFD"] }, targets, "x");
    expect(r.scope.kind).toBe("todo");
    expect(r.scope.reason).toMatch(/se estresa todo/);
    expect(r.targets).toHaveLength(3);
  });

  it("sin propuesta o vacía → todo", () => {
    expect(resolveScope(undefined, targets, "Sin IA").scope).toEqual({ kind: "todo", assetClasses: [], symbols: [], reason: "Sin IA", excluded: 0 });
    expect(resolveScope({ assetClasses: [], symbols: [], reason: "General" }, targets, "x").scope.reason).toBe("General");
  });
});

describe("POST /stress con 3 situaciones", () => {
  const [, , paso2019, , paso2023, deval2023] = FIXTURE_CRISES;
  const app = (discover: () => Promise<SituationsResult>) => {
    const a = new Hono().route("/", stressRoutes({ mcp: withAssetInfo(), traces: new InMemoryTraceLogger(), discoverSituations: discover }));
    a.onError((err, c) => c.json({ error: err.message }, err instanceof HttpError ? err.status : 500));
    return a;
  };
  const post = (a: Hono, headline: string) =>
    a.request("/stress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ headline, profile: "moderado" }) });

  it("devuelve scenarios alineados, outlook con rangos y scope", async () => {
    const a = app(async () => ({
      crisis: paso2019,
      situations: [
        { crisis: paso2019, reason: "PASO", tone: "negativa" },
        { crisis: paso2023, reason: "PASO 23", tone: "mixta" },
        { crisis: deval2023, reason: "Deval", tone: "mixta" },
      ],
      sources: [],
      scope: { assetClasses: ["accion"], symbols: ["NOPE"], reason: "Habla de acciones" },
    }));
    const res = await post(a, "Se desploman las acciones argentinas");
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.scenarios).toHaveLength(3);
    expect(body.scope).toMatchObject({ kind: "parcial", assetClasses: ["accion"], symbols: [] });
    expect(body.scope!.excluded).toBeGreaterThan(0);
    const n = body.impacts.length;
    expect(n).toBeGreaterThan(0);
    for (const s of body.scenarios!) {
      expect(s.impacts.map((i) => i.symbol)).toEqual(body.impacts.map((i) => i.symbol));
      expect(s.analog.window).toEqual(expect.objectContaining({ from: expect.any(String) }));
    }
    for (const i of body.impacts) expect(i.assetClass).toMatch(/^Acciones/);
    expect(body.analog?.id).toBe(paso2019.id);
    expect(body.total).toEqual(body.scenarios![0].total);
    expect(body.outlook?.rows).toHaveLength(n);
    expect(body.outlook?.source).toBe("calculo");
    const t = body.outlook!.total;
    expect(t.min).toBeLessThanOrEqual(t.avg);
    expect(t.avg).toBeLessThanOrEqual(t.max);
    // Sin IA: el veredicto corto, primero el rango (los nombres van en las tarjetas).
    expect(body.outlook!.summary).toMatch(/^En 3 situaciones parecidas tu cartera se movió entre/);
    expect(body.outlook!.summary.length).toBeLessThanOrEqual(220);

    const trace = getTrace(body.traceId) as Trace;
    expect(trace.steps.filter((s) => s.step === "data")).toHaveLength(3);
    expect(trace.steps.find((s) => s.step === "alternatives")!.detail).toMatchObject({ ignoredScope: { symbols: ["NOPE"] } });
  });

  it("sin precedente → noPrecedent sin scenarios", async () => {
    const res = await post(app(async () => ({ crisis: null, reason: "No se encontró nada", cause: "sin-antecedente" })), "Messi");
    const body = (await res.json()) as StressResponse;
    expect(body.noPrecedent).toBe(true);
    expect(body.scenarios).toBeUndefined();
  });
});
