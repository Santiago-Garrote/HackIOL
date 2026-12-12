import { describe, expect, it } from "vitest";
import type { Option } from "../../src/contracts.js";
import { applyTaxes, estimateTax, TAX_RULES } from "../../src/recommender/taxes.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

function option(over: Partial<Option>): Option {
  return {
    id: "opt",
    kind: "caucion",
    instrument: "x",
    title: "Caución",
    amount: { currency: "ARS", amount: 1_000_000 },
    termDays: 30,
    finalAmount: { currency: "ARS", amount: 1_016_000 },
    netResult: { currency: "ARS", amount: 16_000 },
    fees: { currency: "ARS", amount: 0 },
    riskLevel: "bajo",
    risks: [],
    explanation: "Base.",
    order: { type: "caucion", currency: "ARS", amount: 1_000_000, termDays: 30 },
    traceId: "none",
    ...over,
  };
}

describe("taxes (#80)", () => {
  it("caución, LECAP y MEP: exentos para persona humana residente", () => {
    for (const kind of ["caucion", "lecap", "mep"] as const) {
      expect(TAX_RULES[kind]?.rate).toBe(0);
      expect(estimateTax(option({ kind }), 1500).tax).toBe(0);
    }
  });

  it("muestra el neto antes y después, con el supuesto y sin cambiar números", () => {
    const o = option({});
    const [t] = applyTaxes([o], { mep: 1500 });
    expect(t!.finalAmount).toEqual(o.finalAmount);
    expect(t!.netResult).toEqual(o.netResult);
    expect(t!.explanation).toContain("estimado, consultá a tu contador");
    expect(t!.explanation).toContain("Antes de impuestos ganás $16.000,00");
    expect(t!.explanation).toContain("después de impuestos, lo mismo");
  });

  it("MEP: la ganancia en pesos se calcula al dólar MEP de hoy", () => {
    const o = option({ kind: "mep", finalAmount: { currency: "USD", amount: 600 }, netResult: { currency: "USD", amount: 600 } });
    expect(estimateTax(o, 1700).gain).toBeCloseTo(20_000, 2);
    expect(applyTaxes([o], { mep: 1700 })[0]!.explanation).toContain("al dólar MEP de hoy");
  });

  it("deja el cálculo en la traza como reasoning", () => {
    const trace = startTrace("recommend", []);
    applyTaxes([option({ traceId: trace.id })], { mep: 1500 });
    const step = getTrace(trace.id)!.steps.find((s) => s.step === "reasoning" && s.summary.startsWith("Impuestos"));
    expect(step?.detail).toMatchObject({ netBeforeTaxArs: 16_000, taxArs: 0, netAfterTaxArs: 16_000 });
  });

  it("instrumento sin regla: lo dice y no inventa un impuesto", () => {
    const [t] = applyTaxes([option({ kind: "opcion" })], { mep: 1500 });
    expect(t!.explanation).toContain("no estimamos los impuestos");
  });
});
