import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { StressResponse, StressScenario, Trace } from "../src/contracts.js";
import { HttpError } from "../src/http-error.js";
import type { McpClient } from "../src/mcp/types.js";
import { stressRoutes } from "../src/routes/stress.js";
import type { Crisis } from "../src/stress/crises.js";
import { forgetLocalCrises } from "../src/stress/crises.js";
import { clearDiscoveryCache, discoverSituations, toMentioned, type SituationsResult } from "../src/stress/discover.js";
import { allNoData, buildOutlook } from "../src/stress/outlook.js";
import { HYPOTHETICAL_VALUE, mentionedScope } from "../src/stress/scope.js";
import { InMemoryTraceLogger } from "../src/traces/index.js";
import { getTrace } from "../src/traces/store.js";

const TODAY = new Date("2026-12-12T12:00:00Z");

const crisis: Crisis = {
  id: "web-tension-taiwan-2022",
  name: "Tensión en Taiwán 2022",
  date: "2022-08-02",
  window: { from: "2022-07-25", to: "2022-08-31" },
  summary: "Visita de Pelosi a Taiwán",
  tags: [],
};

/** MCP falso: cartera real de 2 acciones y precios solo para los símbolos de `prices`. */
function fakeMcp(prices: Record<string, [number, number]>, calls: string[] = []): McpClient {
  return {
    async callTool<T>(name: string, args: Record<string, unknown> = {}) {
      calls.push(`${name}:${String(args.symbol ?? "")}`);
      if (name === "get_portfolio")
        return {
          positions: [
            { quantity: 100, unit_price: 3000, asset: { symbol: "GGAL", description: "Galicia", type: "ACCIONES", units_per_lot: 1 } },
            { quantity: 100, unit_price: 2000, asset: { symbol: "YPFD", description: "YPF", type: "ACCIONES", units_per_lot: 1 } },
          ],
        } as T;
      if (name === "get_asset_info") return { symbol: args.symbol, type: "ACCIONES", currency: "peso_Argentino" } as T;
      if (name === "get_price_history") {
        const p = prices[String(args.symbol)];
        if (!p) throw new Error(`sin historia para ${String(args.symbol)}`);
        return { bars: [{ date: String(args.from_date), close: p[0] }, { date: String(args.to_date), close: p[1] }] } as T;
      }
      throw new Error(`tool inesperada ${name}`);
    },
  };
}

function fakeFetch(json: unknown): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(json), citations: [] }] }), { status: 200 })) as typeof fetch;
}

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => {
  clearDiscoveryCache();
  forgetLocalCrises();
  vi.unstubAllEnvs();
});

describe("toMentioned", () => {
  it("valida ticker, clase, repetidos y máximo 5", () => {
    const r = toMentioned([
      { label: "Nvidia", symbol: "nvda", assetClass: "cedear" },
      { label: "TSMC", symbol: "TSM", assetClass: "CEDEAR" },
      { label: "Malo", symbol: "NO VALE", assetClass: "cedear" },
      { label: "Cripto", symbol: "BTC", assetClass: "cripto" },
      { label: "Otra vez", symbol: "NVDA", assetClass: "cedear" },
      { symbol: "AAPL", assetClass: "cedear" },
      { symbol: "GGAL", assetClass: "accion" },
      { symbol: "AL30", assetClass: "bono_usd" },
      { symbol: "MSFT", assetClass: "cedear" },
    ]);
    expect(r.map((m) => m.symbol)).toEqual(["NVDA", "TSM", "AAPL", "GGAL", "AL30"]);
    expect(r[0]).toEqual({ label: "Nvidia", symbol: "NVDA", assetClass: "cedear" });
    expect(r[2].label).toBe("AAPL");
    expect(toMentioned("NVDA")).toEqual([]);
  });

  it("discoverSituations devuelve mentioned validado", async () => {
    const r = await discoverSituations("China invade Taiwán, tengo todo en Nvidia y TSMC", {
      apiKey: "k",
      today: TODAY,
      fetchImpl: fakeFetch({
        situations: [{ ...crisis, id: "taiwan-2022", tone: "negativa", reason: "Tensión China-Taiwán" }],
        mentioned: [
          { label: "Nvidia", symbol: "NVDA", assetClass: "cedear" },
          { label: "TSMC", symbol: "TSM", assetClass: "cedear" },
          { label: "Basura", symbol: "$$$", assetClass: "cedear" },
        ],
      }),
    });
    if (!r.crisis) throw new Error("esperaba situaciones");
    expect(r.mentioned?.map((m) => m.symbol)).toEqual(["NVDA", "TSM"]);
  });
});

describe("mentionedScope", () => {
  it("reparte el valor real en partes iguales; sin cartera, el monto de ejemplo", () => {
    const m = mentionedScope(
      [
        { label: "Nvidia", symbol: "NVDA", assetClass: "cedear" },
        { label: "TSMC", symbol: "TSM", assetClass: "cedear" },
      ],
      500_000,
    );
    expect(m.targets.map((t) => t.value)).toEqual([250_000, 250_000]);
    expect(m.scope).toMatchObject({ kind: "mencionada", assetClasses: ["cedear"], symbols: ["NVDA", "TSM"], excluded: 0 });
    expect(m.scope.mentioned).toHaveLength(2);
    const empty = mentionedScope([{ label: "Dólares", symbol: "USD", assetClass: "bono_usd" }], 0);
    expect(empty.total).toBe(HYPOTHETICAL_VALUE);
    expect(empty.targets[0]).toMatchObject({ dollar: true, value: HYPOTHETICAL_VALUE });
  });
});

describe("POST /stress con cartera mencionada", () => {
  const app = (mcp: McpClient, discover: () => Promise<SituationsResult>) => {
    const a = new Hono().route("/", stressRoutes({ mcp, traces: new InMemoryTraceLogger(), discoverSituations: discover }));
    a.onError((err, c) => c.json({ error: err.message }, err instanceof HttpError ? err.status : 500));
    return a;
  };
  const post = (a: Hono, headline: string) =>
    a.request("/stress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ headline, profile: "moderado" }) });
  const found = (): Promise<SituationsResult> =>
    Promise.resolve({
      crisis,
      situations: [{ crisis, reason: "China-Taiwán", tone: "negativa" }],
      sources: [],
      mentioned: [
        { label: "Nvidia", symbol: "NVDA", assetClass: "cedear" },
        { label: "TSMC", symbol: "TSM", assetClass: "cedear" },
      ],
    });

  it("reemplaza la cartera real por la mencionada, con el mismo valor total", async () => {
    const calls: string[] = [];
    const res = await post(app(fakeMcp({ NVDA: [100, 80], TSM: [100, 90] }, calls), found), "China invade Taiwán, tengo todo en nvidia y tsmc");
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.scope).toMatchObject({ kind: "mencionada", symbols: ["NVDA", "TSM"], excluded: 0 });
    expect(body.scope!.reason).toMatch(/partes iguales/);
    expect(body.impacts.map((i) => i.symbol)).toEqual(["NVDA", "TSM"]);
    expect(body.portfolioValue?.amount).toBe(500_000);
    expect(body.total.pct).toBeCloseTo(-0.15, 4);
    expect(calls).not.toContain("get_price_history:GGAL");
    const trace = getTrace(body.traceId) as Trace;
    expect(trace.steps.some((s) => s.step === "reasoning" && /Cartera mencionada/.test(s.summary))).toBe(true);
  });

  it("sin precios en IOL para nada → outlook 'sin precios', sin fingir 0%", async () => {
    const res = await post(app(fakeMcp({}), found), "China invade Taiwán, tengo todo en nvidia y tsmc");
    const body = (await res.json()) as StressResponse;
    expect(body.scenarios!.every((s) => s.impacts.every((i) => i.noData))).toBe(true);
    expect(body.outlook?.summary).toMatch(/No hay precios de IOL/);
    expect(body.outlook?.source).toBe("calculo");
  });
});

describe("buildOutlook sin datos", () => {
  it("todas las celdas sin datos → resumen sin IA", async () => {
    const scenarios: StressScenario[] = [
      {
        analog: { ...crisis, reason: "x", summary: "y", window: crisis.window, tone: "negativa" },
        impacts: [
          { label: "NVDA (sin datos)", symbol: "NVDA", assetClass: "CEDEARs", shockPct: 0, impact: { currency: "ARS", amount: 0 }, noData: true },
        ],
        total: { pct: 0, amount: { currency: "ARS", amount: 0 } },
      },
    ];
    expect(allNoData(scenarios)).toBe(true);
    const fetchImpl = vi.fn();
    const o = await buildOutlook("algo", scenarios, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(o.source).toBe("calculo");
    expect(o.summary).toContain("NVDA");
    expect(o.summary).toMatch(/No hay precios de IOL/);
    expect(o.summary.length).toBeLessThanOrEqual(220);
  });
});
