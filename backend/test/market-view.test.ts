import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { McpClient } from "../src/mcp/types.js";
import { buildMarketView, type IolOptionsChain, type MarketView } from "../src/routes/market-view.js";

const app = createApp({ config: loadConfig({}), mcp: new FixtureMcpClient() });

describe("GET /market-view (#91)", () => {
  it("devuelve la IV ATM de GGAL y la curva de tasa fija desde las fixtures del simulador", async () => {
    const res = await app.request("/market-view");
    expect(res.status).toBe(200);
    const body = (await res.json()) as MarketView;

    // Fixture del 12/12/2026: spot 4983,07. El vencimiento del 18/12 (6 días) se saltea por ruidoso;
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
    expect(body.curve.points.length).toBeGreaterThan(2);
    const days = body.curve.points.map((p) => p.days);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(body.curve.shortRatePct).toBe(body.curve.points[0]!.tirPct);
    expect(body.curve.slope).toBe("positiva");

    expect(body.readout.length).toBeGreaterThanOrEqual(2);
    expect(body.readout.length).toBeLessThanOrEqual(3);
    expect(body.readout[0]).toContain("GGAL");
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
