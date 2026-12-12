import { describe, expect, it } from "vitest";
import type { Option } from "../../src/contracts.js";
import { applyAdjustments } from "../../src/recommender/adjustments.js";

const base = {
  amount: { currency: "ARS" as const, amount: 1_000_000 },
  termDays: 30,
  fees: { currency: "ARS" as const, amount: 0 },
  riskLevel: "bajo" as const,
  traceId: "t",
};

const caucion: Option = {
  ...base,
  id: "opt-caucion",
  kind: "caucion",
  instrument: "Caución 30 días",
  title: "Caución",
  finalAmount: { currency: "ARS", amount: 1_020_000 },
  netResult: { currency: "ARS", amount: 20_000 },
  tna: 0.365,
  risks: ["La plata queda inmovilizada hasta el 11/01/2027: no la podés retirar antes."],
  explanation: "Caución.",
  order: { type: "caucion", currency: "ARS", amount: 1_000_000, termDays: 30 },
};

const lecap: Option = {
  ...base,
  id: "opt-lecap-x",
  kind: "lecap",
  instrument: "S15E7",
  title: "LECAP",
  finalAmount: { currency: "ARS", amount: 1_025_000 },
  netResult: { currency: "ARS", amount: 25_000 },
  tna: 0.3,
  risks: ["Si la vendés antes del vencimiento, el precio puede ser menor y ganar menos o perder."],
  explanation: "LECAP.",
  order: { type: "order", symbol: "S15E7", market: "BCBA", side: "buy", amount: 1_000_000, settlementTerm: "t1" },
};

const mep: Option = {
  ...base,
  id: "opt-mep",
  kind: "mep",
  instrument: "AL30 → AL30D",
  title: "MEP",
  riskLevel: "medio",
  finalAmount: { currency: "USD", amount: 800 },
  netResult: { currency: "USD", amount: 800 },
  breakevenMep: 1250,
  risks: ["Parking de 1 día: entre comprar el AL30 y vender el AL30D tenés que esperar un día hábil."],
  explanation: "MEP.",
  order: { type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount: 1_000_000, settlementTerm: "t1" },
};

const MEP_RATE = 1250;

describe("applyAdjustments (#71)", () => {
  it("t1: resta un día sin rendir a la TNA de la caución", () => {
    const [, l] = applyAdjustments([caucion, lecap], { mep: MEP_RATE });
    const dayCost = 1_000_000 * 0.365 / 365; // $1.000
    expect(l!.finalAmount.amount).toBeCloseTo(1_025_000 - dayCost, 2);
    expect(l!.netResult.amount).toBeCloseTo(25_000 - dayCost, 2);
    expect(l!.explanation).toContain("t1");
    expect(l!.explanation).toContain("Liquidez");
  });

  it("sin caución usa la TNA de la propia opción", () => {
    const [l] = applyAdjustments([lecap], { mep: MEP_RATE });
    expect(l!.finalAmount.amount).toBeCloseTo(1_025_000 - (1_000_000 * 0.3) / 365, 2);
    expect(l!.explanation).toContain("la de esta misma opción");
  });

  it("la caución no cambia sus números y explica que queda inmovilizada", () => {
    const [c] = applyAdjustments([caucion, lecap, mep], { mep: MEP_RATE });
    expect(c!.finalAmount).toEqual(caucion.finalAmount);
    expect(c!.netResult).toEqual(caucion.netResult);
    expect(c!.explanation).toContain("inmovilizada");
    expect(c!.risks.filter((r) => /inmovilizada/.test(r))).toHaveLength(1);
  });

  it("MEP: resta el parking en dólares y reescala el dólar de equilibrio", () => {
    const [, m] = applyAdjustments([caucion, mep], { mep: MEP_RATE });
    const costUsd = 1_000 / MEP_RATE; // US$0,80
    expect(m!.finalAmount.amount).toBeCloseTo(800 - costUsd, 2);
    expect(m!.netResult.amount).toBe(m!.finalAmount.amount);
    expect(m!.breakevenMep).toBeCloseTo((1250 * 800) / m!.finalAmount.amount, 1);
    expect(m!.risks.filter((r) => /parking/i.test(r))).toHaveLength(1);
    expect(m!.explanation).toContain("parking");
  });

  it("explica el riesgo según su nivel", () => {
    const [c, , m] = applyAdjustments([caucion, lecap, mep], { mep: MEP_RATE });
    expect(c!.explanation).toContain("Riesgo bajo");
    expect(m!.explanation).toContain("Riesgo medio");
  });

  it("no muta las opciones de entrada y mantiene los ids", () => {
    const before = JSON.stringify([caucion, lecap, mep]);
    const out = applyAdjustments([caucion, lecap, mep], { mep: MEP_RATE });
    expect(JSON.stringify([caucion, lecap, mep])).toBe(before);
    expect(out.map((o) => o.id)).toEqual(["opt-caucion", "opt-lecap-x", "opt-mep"]);
  });

  it("un tipo desconocido sin orden t1 pasa sin cambios de números", () => {
    const fci: Option = { ...caucion, id: "opt-fci", kind: "fci", order: { type: "caucion", currency: "ARS", amount: 1, termDays: 1 } };
    const other = { ...fci, kind: "accion" as const, order: { ...lecap.order, settlementTerm: "t0" as const } };
    const [o] = applyAdjustments([other], { mep: MEP_RATE });
    expect(o!.finalAmount).toEqual(other.finalAmount);
  });
});
