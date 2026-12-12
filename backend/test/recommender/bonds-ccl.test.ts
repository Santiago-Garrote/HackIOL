import { describe, expect, it } from "vitest";
import type { McpClient } from "../../src/mcp/types.js";
import { buildBondArsOption, pickCerBond } from "../../src/recommender/options/bond-ars.js";
import { buildBondUsdOption } from "../../src/recommender/options/bond-usd.js";
import { buildCclOption } from "../../src/recommender/options/ccl.js";
import type { CurvePoint } from "../../src/recommender/options/lecap.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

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

function fakeMcp(responses: Record<string, unknown>): McpClient {
  return {
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const key = `${name}:${String(args.ticker ?? args.symbol ?? args.curve_id ?? "")}`;
      if (!(key in responses)) throw new Error(`sin respuesta para ${key}`);
      return responses[key] as T;
    },
  };
}

describe("pickCerBond", () => {
  it("elige el cupón cero que vence más cerca, ignorando los de menos de 30 días y los con cupón", () => {
    expect(pickCerBond(CER_POINTS, 30)?.ticker).toBe("X29E7");
    expect(pickCerBond(CER_POINTS, 90)?.ticker).toBe("TZXM7");
    expect(pickCerBond([point("TZXD6", 1)], 30)).toBeNull();
  });
});

describe("buildBondArsOption", () => {
  const mcp = fakeMcp({
    "get_yield_curve:ars-cer-soberana": { as_of: "2026-12-12T15:42:17-03:00", points: CER_POINTS },
    "simulate_fixed_income_by_amount:X29E7": {
      ticker: "X29E7",
      instrument_type: "BILL",
      payment_currency: "ARS",
      maturity_date: "2027-01-29T00:00:00",
      tir: 0.014269254110339524,
      total_to_collect: 1001787.1512515108,
      gain: 1787.2024515108205,
    },
  });

  it("$1.000.000 a 30 días: X29E7 con la simulación de IOL menos 0,5% de comisión", async () => {
    const trace = startTrace("recommend");
    const opt = await buildBondArsOption({ amount: ars(1_000_000), termDays: 30 }, mcp, trace.id);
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
  });

  it("devuelve null para montos en dólares", async () => {
    expect(await buildBondArsOption({ amount: { currency: "USD", amount: 1000 }, termDays: 30 }, mcp, "t")).toBeNull();
  });
});

describe("buildBondUsdOption", () => {
  const mcp = fakeMcp({
    "simulate_fixed_income_by_amount:AL30D": {
      ticker: "AL30D",
      payment_currency: "USD",
      applied_exchange_rate: 1650.5580467807476,
      amount_invested: 605.458,
      maturity_date: "2030-07-09T00:00:00",
      tir: 0.1567284473988174,
    },
  });

  it("muestra el resultado en dólares, con riesgo soberano en dólares y el dólar de equilibrio", async () => {
    const opt = await buildBondUsdOption({ amount: ars(1_000_000), termDays: 30 }, mcp, "t");
    const usdIn = 605.458 / 1.005;
    const expected = usdIn * Math.pow(1.1567284473988174, 30 / 365) * 0.995;
    expect(opt!.kind).toBe("bono_usd");
    expect(opt!.finalAmount.currency).toBe("USD");
    expect(opt!.finalAmount.amount).toBeCloseTo(expected, 2);
    expect(opt!.breakevenMep).toBeCloseTo(1_000_000 / opt!.finalAmount.amount, 1);
    expect(opt!.riskLevel).toBe("alto");
    expect(opt!.risks.join(" ")).toMatch(/soberano en dólares/);
    expect(opt!.explanation).toMatch(/antes de impuestos/);
  });
});

describe("buildCclOption", () => {
  const quote = (last: number, ask: number, bid: number) => ({
    trade: { lot_price: { value: last }, units_per_lot: 100 },
    asks: [{ price: ask }],
    bids: [{ price: bid }],
  });
  const mcp = fakeMcp({
    "get_asset_quote:GD30": quote(86_800, 86_900, 86_700),
    "get_asset_quote:GD30C": quote(47.44, 47.4, 47.3),
  });

  it("calcula el CCL implícito GD30/GD30C y lo muestra como opción mep 'CCL …'", async () => {
    const trace = startTrace("recommend");
    const opt = await buildCclOption({ amount: ars(1_000_000), termDays: 30 }, mcp, trace.id);
    expect(opt!.kind).toBe("mep");
    expect(opt!.instrument).toBe("CCL GD30 → GD30C");
    expect(opt!.finalAmount.currency).toBe("USD");
    expect(opt!.breakevenMep).toBeGreaterThan(86_800 / 47.44);
    expect(opt!.explanation).toMatch(/antes de impuestos/);
    const data = getTrace(trace.id)!.steps.find((s) => s.step === "data");
    expect(data!.summary).toMatch(/1\.829,68/);
  });
});
