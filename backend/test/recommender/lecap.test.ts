import { describe, expect, it } from "vitest";
import { FixtureMcpClient } from "../../src/mcp/fixture-client.js";
import { unitFixtures } from "../unit-fixtures.js";
import type { McpClient } from "../../src/mcp/types.js";
import { buildLecapOption, pickLecap, type CurvePoint } from "../../src/recommender/options/lecap.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

const mcp = unitFixtures();
const ars = (amount: number) => ({ currency: "ARS" as const, amount });

describe("buildLecapOption", () => {
  it("$1.000.000 a 30 días: T15E7 con los números de la simulación de IOL", async () => {
    const trace = startTrace("recommend");
    const opt = await buildLecapOption({ amount: ars(1_000_000), termDays: 30 }, mcp, trace.id);

    expect(opt).not.toBeNull();
    expect(opt!.kind).toBe("lecap");
    expect(opt!.instrument).toBe("T15E7");
    expect(opt!.termDays).toBe(32);
    // gain del fixture simulate_fixed_income_by_amount (18.805,88), menos la comisión estimada de 0,5%:
    // se invierte 1.000.000 / 1,005 y se cobra (1.000.000 + gain) / 1,005.
    expect(opt!.netResult).toEqual(ars(13737.19));
    expect(opt!.finalAmount.amount).toBeCloseTo(1_013_737.19, 6);
    expect(opt!.finalAmount.amount - opt!.amount.amount).toBeCloseTo(opt!.netResult.amount, 6);
    expect(opt!.tna).toBeCloseTo(0.21440539350846688, 12);
    expect(opt!.fees).toEqual(ars(4975.12));
    expect(opt!.risks.join(" ")).toMatch(/comisión es estimada: 0.5%/);
    expect(opt!.riskLevel).toBe("bajo");
    expect(opt!.risks.join(" ")).toMatch(/antes del vencimiento/);
    expect(opt!.risks.join(" ")).toMatch(/soberano en pesos/);
    expect(opt!.explanation).toMatch(/antes de impuestos/);
    expect(opt!.explanation).toMatch(/15\/01\/2027/);
    expect(opt!.order).toEqual({
      type: "order",
      symbol: "T15E7",
      market: "BCBA",
      side: "buy",
      amount: 1_000_000,
      settlementTerm: "t1",
    });
    expect(opt!.traceId).toBe(trace.id);
    expect(getTrace(trace.id)!.steps.map((s) => s.step)).toContain("reasoning");
  });

  it("$500.000 a 60 días: LECAP S16F7, con la TNA de la curva porque el simulador da 0 para letras", async () => {
    const opt = await buildLecapOption({ amount: ars(500_000), termDays: 60 }, mcp, "trace-test");
    expect(opt!.instrument).toBe("S16F7");
    expect(opt!.title).toMatch(/^LECAP que vence el 16\/02\/2027/);
    expect(opt!.termDays).toBe(64);
    expect(opt!.netResult.amount).toBeCloseTo(19784.41, 6);
    expect(opt!.tna).toBeCloseTo(0.256986332624872, 12);
  });

  it("devuelve null si ninguna LECAP vence cerca del plazo", async () => {
    expect(await buildLecapOption({ amount: ars(1_000_000), termDays: 5 }, mcp, "t")).toBeNull();
    expect(await buildLecapOption({ amount: ars(1_000_000), termDays: 365 }, mcp, "t")).toBeNull();
  });

  it("devuelve null para montos en dólares", async () => {
    expect(await buildLecapOption({ amount: { currency: "USD", amount: 1000 }, termDays: 30 }, mcp, "t")).toBeNull();
  });

  it("devuelve null, sin romper, si una tool falla", async () => {
    const broken: McpClient = { callTool: async () => Promise.reject(new Error("mercado cerrado")) };
    const trace = startTrace("recommend");
    expect(await buildLecapOption({ amount: ars(1_000_000), termDays: 30 }, broken, trace.id)).toBeNull();
    expect(JSON.stringify(getTrace(trace.id)!.steps)).toMatch(/mercado cerrado/);
  });
});

describe("pickLecap", () => {
  const p = (ticker: string, days: number, extra: Partial<CurvePoint> = {}): CurvePoint => ({
    ticker,
    state: "fitted",
    days,
    maturity_date: "2027-01-01",
    tir: 0.3,
    tna: 0.28,
    final_amount: 110,
    coupon_rate: null,
    ...extra,
  });

  it("elige el vencimiento más cercano y, a igual distancia, el más corto", () => {
    expect(pickLecap([p("A", 25), p("B", 35)], 30)!.ticker).toBe("A");
    expect(pickLecap([p("A", 20), p("B", 33)], 30)!.ticker).toBe("B");
  });

  it("descarta bonos con cupón, inválidos y los que se pasan de la tolerancia", () => {
    expect(pickLecap([p("CUP", 30, { coupon_rate: 0.29, final_amount: null })], 30)).toBeNull();
    expect(pickLecap([p("INV", 30, { state: "invalid" })], 30)).toBeNull();
    expect(pickLecap([p("LEJOS", 39)], 30)).toBeNull();
  });
});
