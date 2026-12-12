import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { McpClient } from "../src/mcp/types.js";
import { buildMarketView, type IolOptionsChain, type MarketView } from "../src/routes/market-view.js";
import { fakeMcp } from "./helpers/fake-mcp.js";

/** Cartera con BMA (vale más, sin opciones) y GGAL; cadena y curva con forma de las de IOL. */
const mcp = fakeMcp({
  get_portfolio: () => ({
    positions: [
      { quantity: 100, unit_price: 4983.07, asset: { symbol: "GGAL", type: "ACCIONES" } },
      { quantity: 200, unit_price: 9000, asset: { symbol: "BMA", type: "ACCIONES" } },
      { quantity: 1000, unit_price: 1.08, asset: { symbol: "S29E7", type: "LETRAS" } },
    ],
  }),
  get_options_chain: ({ symbol }) => {
    if (symbol !== "GGAL") throw new Error(`${symbol} no tiene opciones`);
    return {
      underlying: "GGAL",
      spot_price: 4983.07,
      options: [
        // 6 días: se saltea por ruidoso.
        { symbol: "GFGC5000DI", option_type: "C", strike_price: 5000, expiration: "2026-12-18T17:00:00", implied_volatility: 0.9 },
        { symbol: "GFGC5000FE", option_type: "C", strike_price: 5000, expiration: "2027-02-19T17:00:00", implied_volatility: 0.4555 },
        { symbol: "GFGV5000FE", option_type: "V", strike_price: 5000, expiration: "2027-02-19T17:00:00", implied_volatility: 0.4262 },
        { symbol: "GFGC5400FE", option_type: "C", strike_price: 5400, expiration: "2027-02-19T17:00:00", implied_volatility: 0.41 },
      ],
    };
  },
  get_yield_curve: () => ({
    as_of: "2026-12-12T15:00:00-03:00",
    curve_id: "ars-fija-soberana",
    label: "Pesos · tasa fija · soberana",
    points: [
      { ticker: "S16F7", days: 66, tir: 0.29, state: "fitted" },
      { ticker: "S29E7", days: 48, tir: 0.28, state: "fitted" },
      { ticker: "T15E7", days: 34, tir: 0.27, state: "fitted" },
    ],
  }),
});
const app = createApp({ config: loadConfig({}), mcp });

describe("GET /market-view (#91)", () => {
  it("devuelve la IV ATM de la acción de la cartera con opciones y la curva de tasa fija", async () => {
    const res = await app.request("/market-view");
    expect(res.status).toBe(200);
    const body = (await res.json()) as MarketView;

    // Spot 4983,07. El vencimiento del 18/12 (6 días) se saltea por ruidoso;
    // el ATM es el strike 5000 de febrero, IV promedio call 45,55 % y put 42,62 % → 44,1 %.
    expect(body.options).toMatchObject({
      underlying: "GGAL",
      spot: 4983.07,
      atmStrike: 5000,
      expiration: "2027-02-19",
      impliedVolPct: 44.1,
      source: "get_options_chain",
    });
    expect(body.options.impliedMove30dPct).toBeCloseTo(44.085 * Math.sqrt(30 / 365), 1);

    expect(body.curve.curveId).toBe("ars-fija-soberana");
    expect(body.curve.source).toBe("get_yield_curve");
    expect(body.curve.points.length).toBe(3);
    const days = body.curve.points.map((p) => p.days);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(body.curve.shortRatePct).toBe(body.curve.points[0]!.tirPct);
    expect(body.curve.slope).toBe("positiva");

    expect(body.readout.length).toBeGreaterThanOrEqual(2);
    expect(body.readout.length).toBeLessThanOrEqual(3);
    expect(body.readout[0]).toContain("GGAL");
    // BMA vale más en la cartera pero no tiene cadena de opciones: se saltea.
    expect(body.options.underlyingReason).toMatch(/^GGAL: la acción más grande de tu cartera con opciones \(.*BMA.*no tienen opciones/);
    expect(Number.isNaN(Date.parse(body.asOf))).toBe(false);
  });

  it("si el MCP falla → 502", async () => {
    const broken: McpClient = {
      callTool: async () => {
        throw new Error("simulador caído");
      },
    } as unknown as McpClient;
    const res = await createApp({ config: loadConfig({}), mcp: broken }).request("/market-view");
    expect(res.status).toBe(502);
  });
});

describe("buildMarketView", () => {
  const now = new Date("2026-12-12T15:00:00-03:00");
  const curve = {
    curve_id: "ars-fija-soberana",
    points: [
      { ticker: "LARGO", days: 300, tir: 0.25, state: "fitted" },
      { ticker: "CORTO", days: 30, tir: 0.32, state: "fitted" },
      { ticker: "ROTO", days: 60, tir: null, state: "excluded" },
    ],
  };

  it("ignora IV absurdas y opciones viejas, y detecta la curva invertida", () => {
    const chain: IolOptionsChain = {
      underlying: "GGAL",
      spot_price: 1000,
      options: [
        { symbol: "A", option_type: "C", strike_price: 1000, expiration: "2027-01-15T15:30:00", implied_volatility: 9.5 },
        { symbol: "B", option_type: "V", strike_price: 1000, expiration: "2027-01-15T15:30:00", implied_volatility: 0.5, is_stale: true },
        { symbol: "C", option_type: "C", strike_price: 1100, expiration: "2027-01-15T15:30:00", implied_volatility: 0.4 },
        { symbol: "D", option_type: "V", strike_price: 950, expiration: "2027-01-15T15:30:00", implied_volatility: 0 },
      ],
    };
    const view = buildMarketView(chain, curve, now);
    expect(view.options.atmStrike).toBe(1100);
    expect(view.options.impliedVolPct).toBe(40);
    expect(view.curve.points.map((p) => p.ticker)).toEqual(["CORTO", "LARGO"]);
    expect(view.curve.slope).toBe("invertida");
  });

  it("si solo hay vencimientos cortos, usa el más próximo", () => {
    const chain: IolOptionsChain = {
      underlying: "GGAL",
      spot_price: 1000,
      options: [{ symbol: "A", option_type: "C", strike_price: 1000, expiration: "2026-12-18T15:30:00", implied_volatility: 0.6 }],
    };
    expect(buildMarketView(chain, curve, now).options.expiration).toBe("2026-12-18");
  });
});
