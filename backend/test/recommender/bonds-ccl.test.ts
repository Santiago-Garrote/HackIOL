import { beforeEach, describe, expect, it } from "vitest";
import { resetDiscoveryCache } from "../../src/recommender/market-discovery.js";
import type { FeeRate } from "../../src/recommender/options/fee-rate.js";
import { buildBondArsOption, pickCerBond } from "../../src/recommender/options/bond-ars.js";
import { buildBondUsdOption } from "../../src/recommender/options/bond-usd.js";
import { buildCclOption } from "../../src/recommender/options/ccl.js";
import type { CurvePoint } from "../../src/recommender/options/lecap.js";
import { getTrace, startTrace } from "../../src/traces/store.js";
import { bondQuote, iolMcp } from "./iol.js";

const MEASURED: FeeRate = { rate: 0.005, source: "iol", sample: 4 };
beforeEach(() => resetDiscoveryCache());

const ars = (amount: number) => ({ currency: "ARS" as const, amount });

const point = (ticker: string, days: number, extra: Partial<CurvePoint> = {}): CurvePoint => ({
  ticker,
  state: "fitted",
  days,
  maturity_date: "2027-01-29T00:00:00",
  tir: 0.0068,
  tna: 0,
  final_amount: 107.63,
  coupon_rate: null,
  ...extra,
});

// Datos del simulador, 12/12/2026 ~15:46 ART.
const CER_POINTS = [
  point("TZXD6", 1, { state: "shown" }),
  point("X29E7", 46),
  point("TZXM7", 107, { maturity_date: "2027-03-31T00:00:00", tir: 0.0516 }),
  point("TX28", 696, { final_amount: null, coupon_rate: 0.0225 }),
];


describe("pickCerBond", () => {
  it("elige el cupón cero que vence más cerca, ignorando los de menos de 30 días y los con cupón", () => {
    expect(pickCerBond(CER_POINTS, 30)?.ticker).toBe("X29E7");
    expect(pickCerBond(CER_POINTS, 90)?.ticker).toBe("TZXM7");
    expect(pickCerBond([point("TZXD6", 1)], 30)).toBeNull();
    // Sin tope, un pedido a 30 días terminaba en un bono a casi dos años.
    expect(pickCerBond([point("TZXD8", 650)], 30)).toBeNull();
  });
});

describe("buildBondArsOption", () => {
  const mcp = iolMcp({
    get_yield_curve: (a) => {
      if (a.curve_id !== "ars-cer-soberana") throw new Error(`curva ${String(a.curve_id)}`);
      return { as_of: "2026-12-12T15:42:17-03:00", points: CER_POINTS };
    },
    simulate_fixed_income_by_amount: () => ({
      ticker: "X29E7",
      instrument_type: "BILL",
      payment_currency: "ARS",
      maturity_date: "2027-01-29T00:00:00",
      tir: 0.014269254110339524,
      total_to_collect: 1001787.1512515108,
      gain: 1787.2024515108205,
    }),
  });

  it("$1.000.000 a 30 días: X29E7 con la simulación de IOL menos la comisión medida (0,5%)", async () => {
    const trace = startTrace("recommend");
    const opt = await buildBondArsOption({ amount: ars(1_000_000), termDays: 30 }, mcp, trace.id, MEASURED);
    expect(opt!.kind).toBe("bono_ars");
    expect(opt!.instrument).toBe("X29E7");
    expect(opt!.termDays).toBe(46);
    expect(opt!.finalAmount.amount).toBeCloseTo(1_001_787.2 / 1.005, 1);
    expect(opt!.fees).toEqual(ars(4975.12));
    expect(opt!.explanation).toMatch(/antes de impuestos/);
    expect(opt!.explanation).toMatch(/29\/01\/2027/);
    expect(opt!.risks.join(" ")).toMatch(/16 más de lo que pediste/);
    expect(opt!.risks.join(" ")).toMatch(/soberano en pesos/);
    expect(getTrace(trace.id)!.steps.map((s) => s.step)).toContain("reasoning");
    expect(mcp.calls.some((c) => c.name === "validate_order" && c.args.asset === "X29E7")).toBe(true);
  });

  it("sin comisión medida la deja sin informar", async () => {
    const opt = (await buildBondArsOption({ amount: ars(1_000_000), termDays: 30 }, mcp, "t"))!;
    expect(opt.fees).toEqual(ars(0));
    expect(opt.finalAmount.amount).toBeCloseTo(1_001_787.2, 1);
    expect(opt.risks.some((r) => r.startsWith("Comisión sin informar"))).toBe(true);
  });

  it("devuelve null para montos en dólares", async () => {
    expect(await buildBondArsOption({ amount: { currency: "USD", amount: 1000 }, termDays: 30 }, mcp, "t")).toBeNull();
  });
});

describe("buildBondUsdOption", () => {
  const mcp = iolMcp({
    simulate_fixed_income_by_amount: (a) => {
      if (a.ticker !== "AL30D") throw new Error(`simuló ${String(a.ticker)}`);
      return {
        ticker: "AL30D",
        payment_currency: "USD",
        applied_exchange_rate: 1650.5580467807476,
        amount_invested: 605.458,
        maturity_date: "2030-07-09T00:00:00",
        tir: 0.1567284473988174,
      };
    },
  });

  it("muestra el resultado en dólares, con riesgo soberano en dólares y el dólar de equilibrio", async () => {
    const opt = await buildBondUsdOption({ amount: ars(1_000_000), termDays: 30 }, mcp, "t", MEASURED);
    const usdIn = 605.458 / 1.005;
    const expected = usdIn * Math.pow(1.1567284473988174, 30 / 365) * 0.995;
    expect(opt!.kind).toBe("bono_usd");
    expect(opt!.finalAmount.currency).toBe("USD");
    expect(opt!.finalAmount.amount).toBeCloseTo(expected, 2);
    expect(opt!.breakevenMep).toBeCloseTo(1_000_000 / opt!.finalAmount.amount, 1);
    expect(opt!.riskLevel).toBe("alto");
    expect(opt!.risks.join(" ")).toMatch(/soberano en dólares/);
    expect(opt!.explanation).toMatch(/antes de impuestos/);
    expect(opt!.instrument).toBe("AL30D");
    expect(opt!.order).toMatchObject({ symbol: "AL30D", currency: "USD", amount: 605.46 });
  });

  it("sin comisión medida: dólares brutos y la comisión sin informar", async () => {
    const opt = (await buildBondUsdOption({ amount: ars(1_000_000), termDays: 30 }, mcp, "t"))!;
    expect(opt.finalAmount.amount).toBeCloseTo(605.458 * Math.pow(1.1567284473988174, 30 / 365), 2);
    expect(opt.risks.some((r) => r.startsWith("Comisión sin informar"))).toBe(true);
  });
});

describe("buildCclOption", () => {
  const quotes: Record<string, unknown> = {
    AL30: bondQuote(84_953.43, { volume: 869_132 }),
    AL30C: bondQuote(47.6, { volume: 50_000 }),
    GD30: bondQuote(86_800, { ask: 86_900, bid: 86_700, volume: 1_000_000 }),
    GD30C: bondQuote(47.44, { ask: 47.4, bid: 47.3, volume: 900_000 }),
  };
  const mcp = iolMcp({
    get_asset_quote: (a) => {
      const q = quotes[String(a.symbol)];
      if (!q) throw new Error(`sin cotización ${String(a.symbol)}`);
      return q;
    },
  });

  it("calcula el CCL implícito con el par cable más operado (GD30/GD30C) y lo muestra como opción mep 'CCL …'", async () => {
    const trace = startTrace("recommend");
    const opt = await buildCclOption({ amount: ars(1_000_000), termDays: 30 }, mcp, trace.id, MEASURED);
    expect(opt!.kind).toBe("mep");
    expect(opt!.instrument).toBe("CCL GD30 → GD30C");
    expect(opt!.finalAmount.currency).toBe("USD");
    expect(opt!.breakevenMep).toBeGreaterThan(86_800 / 47.44);
    expect(opt!.explanation).toMatch(/antes de impuestos/);
    const steps = getTrace(trace.id)!.steps;
    expect(steps.some((s) => s.summary.startsWith("Par CCL: GD30/GD30C"))).toBe(true);
    expect(steps.some((s) => s.summary.startsWith("Dólar CCL implícito GD30/GD30C") && s.summary.includes("1.829,68"))).toBe(true);
  });
});
