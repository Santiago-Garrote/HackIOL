import { describe, expect, it } from "vitest";
import type { Option } from "../../src/contracts.js";
import { applyTaxes, estimateTax, type TaxRules } from "../../src/recommender/taxes.js";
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

const FETCHED = "2026-12-12T14:00:00.000Z";
/** Reglas como las que devuelve la búsqueda en internet (en los tests no hay tabla fija). */
const RULES: TaxRules = {
  caucion: { rate: 0, assumption: "el interés está exento", basis: "Ley X", sourceUrl: "https://example.gob.ar", fetchedAt: FETCHED },
  mep: { rate: 0, assumption: "la diferencia de cambio no se grava", basis: "Ley X", sourceUrl: "https://example.gob.ar", fetchedAt: FETCHED },
};

describe("taxes (#80): solo con reglas de internet", () => {
  it("con regla: muestra el neto antes y después, la fecha y la fuente, sin cambiar números", () => {
    const o = option({});
    const [t] = applyTaxes([o], { mep: 1500 }, { rules: RULES });
    expect(t!.finalAmount).toEqual(o.finalAmount);
    expect(t!.netResult).toEqual(o.netResult);
    expect(t!.risks).toEqual([]);
    expect(t!.explanation).toContain("estimado, consultá a tu contador");
    expect(t!.explanation).toContain("Antes de impuestos ganás $16.000,00");
    expect(t!.explanation).toContain("después de impuestos, lo mismo");
    expect(t!.explanation).toContain("Regla buscada en internet el 12/12/2026");
  });

  it("MEP: la ganancia en pesos se calcula al dólar MEP de hoy", () => {
    const o = option({ kind: "mep", finalAmount: { currency: "USD", amount: 600 }, netResult: { currency: "USD", amount: 600 } });
    expect(estimateTax(o, 1700, RULES).gain).toBeCloseTo(20_000, 2);
    expect(applyTaxes([o], { mep: 1700 }, { rules: RULES })[0]!.explanation).toContain("al dólar MEP de hoy");
  });

  it("deja el cálculo en la traza como reasoning", () => {
    const trace = startTrace("recommend", []);
    applyTaxes([option({ traceId: trace.id })], { mep: 1500 }, { rules: RULES });
    const step = getTrace(trace.id)!.steps.find((s) => s.step === "reasoning" && s.summary.startsWith("Impuestos"));
    expect(step?.detail).toMatchObject({ status: "estimado", netBeforeTaxArs: 16_000, taxArs: 0, netAfterTaxArs: 16_000, ruleSource: "internet" });
  });

  it("sin IA: sin estimar, explicado en riesgos, explicación y traza, sin alícuota inventada", () => {
    const trace = startTrace("recommend", []);
    const [t] = applyTaxes([option({ traceId: trace.id })], { mep: 1500 }, { rules: {}, reason: "sin-ia" });
    expect(estimateTax(option({}), 1500, {}).tax).toBeNull();
    expect(t!.risks).toEqual(["Impuestos sin estimar: no hay IA configurada para buscar la normativa vigente en internet."]);
    expect(t!.explanation).toContain("Impuestos sin estimar: no hay IA configurada");
    expect(t!.explanation).toContain("antes de impuestos");
    expect(t!.explanation).not.toMatch(/exento|impuesto estimado/);
    const step = getTrace(trace.id)!.steps.find((s) => s.step === "reasoning" && s.summary.startsWith("Impuestos"));
    expect(step?.detail).toMatchObject({ status: "sin estimar", rate: null, taxArs: null, netAfterTaxArs: null });
  });

  it("búsqueda fallida: lo dice", () => {
    const [t] = applyTaxes([option({})], { mep: 1500 }, { rules: {}, reason: "busqueda-fallo" });
    expect(t!.risks[0]).toContain("la búsqueda de la normativa vigente en internet falló");
  });

  it("instrumento que la búsqueda no trajo: ese queda sin estimar, los demás estimados", () => {
    const [c, l] = applyTaxes([option({}), option({ id: "l", kind: "lecap", title: "LECAP" })], { mep: 1500 }, { rules: RULES });
    expect(c!.risks).toEqual([]);
    expect(l!.risks[0]).toContain("la búsqueda en internet no trajo una regla válida para este tipo de instrumento");
  });
});
