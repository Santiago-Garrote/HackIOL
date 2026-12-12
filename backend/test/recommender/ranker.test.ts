import { describe, expect, it } from "vitest";
import type { Option } from "../../src/contracts.js";
import { MOCK_MEP, mockOptions } from "../../src/mocks/fixtures.js";
import { comparableNetArs, rankOptions } from "../../src/recommender/ranker.js";

const AMOUNT = 1_000_000;
const ctx = { profile: "moderado" as const, mep: MOCK_MEP };
const pesos = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("es-AR")}`;
const options = () => mockOptions(AMOUNT, 30, "trace-test");
const byId = (list: Option[], id: string) => list.find((o) => o.id === id)!;

describe("rankOptions", () => {
  it("una lista vacía devuelve vacío", () => {
    expect(rankOptions([], ctx)).toEqual([]);
    expect(rankOptions([null, undefined], ctx)).toEqual([]);
  });

  it("descarta los null", () => {
    const [lecap, caucion, mep] = options();
    const ranked = rankOptions([null, mep, undefined, caucion, null, lecap], ctx);
    expect(ranked).toHaveLength(3);
  });

  it("ordena por resultado neto en pesos: LECAP > caución > MEP", () => {
    const input = options();
    const ranked = rankOptions([...input].reverse(), ctx);
    expect(ranked.map((o) => o.id)).toEqual(["opt-lecap-t15e7", "opt-caucion", "opt-mep"]);
  });

  it("pasa el MEP a pesos con finalAmount, no con netResult", () => {
    const mep = byId(options(), "opt-mep");
    // Lo que queda en pesos al dólar de hoy es lo invertido menos las comisiones.
    expect(comparableNetArs(mep, MOCK_MEP)).toBeCloseTo(-mep.fees.amount, 6);
    const caucion = byId(options(), "opt-caucion");
    expect(comparableNetArs(caucion, MOCK_MEP)).toBeCloseTo(caucion.netResult.amount, 6);
  });

  it("no modifica ningún número ni el input", () => {
    const input = options();
    const before = structuredClone(input);
    const ranked = rankOptions(input, ctx);

    expect(input).toEqual(before);
    for (const out of ranked) {
      const original = byId(before, out.id);
      const { explanation, ...rest } = out;
      const { explanation: originalExplanation, ...originalRest } = original;
      expect(rest).toEqual(originalRest);
      expect(explanation.startsWith(originalExplanation)).toBe(true);
      expect(explanation.length).toBeGreaterThan(originalExplanation.length);
    }
  });

  it("agrega la frase comparativa, siempre antes de impuestos", () => {
    const input = options();
    const ranked = rankOptions(input, ctx);
    const [lecap, caucion, mep] = ranked;
    const net = (o: Option) => comparableNetArs(o, MOCK_MEP);

    expect(lecap.explanation).toContain(
      `Es la que más te deja de las 3 que comparamos: ${pesos(net(lecap) - net(caucion))} más que la caución, antes de impuestos.`,
    );
    expect(caucion.explanation).toContain(
      `Te deja ${pesos(net(lecap) - net(caucion))} menos que la LECAP T15E7, antes de impuestos.`,
    );
    expect(mep.explanation).toContain(
      `Te deja ${pesos(net(caucion) - net(mep))} menos que la caución, antes de impuestos.`,
    );
    for (const o of ranked) {
      expect(o.explanation.endsWith("antes de impuestos.")).toBe(true);
      expect(o.explanation).not.toMatch(/\$-|te conviene|ganás|recomendamos/i);
    }
  });

  it("aclara que el MEP depende del dólar futuro", () => {
    const mep = byId(rankOptions(options(), ctx), "opt-mep");
    expect(mep.explanation).toContain(`dólar MEP de hoy (${pesos(MOCK_MEP)})`);
    expect(mep.explanation).toContain("depende de cuánto valga el dólar al final del plazo");
  });

  it("menciona el breakevenMep si viene", () => {
    const input = options();
    const lecap = byId(rankOptions(input, ctx), "opt-lecap-t15e7");
    expect(lecap.explanation).toContain(pesos(byId(input, "opt-lecap-t15e7").breakevenMep!));

    const mepWithBreakeven: Option = { ...byId(input, "opt-mep"), breakevenMep: 1700 };
    const [out] = rankOptions([mepWithBreakeven], ctx);
    expect(out.explanation).toContain(`solo si al final del plazo el dólar MEP pasa los ${pesos(1700)}`);
  });

  it("con una sola opción no habla de 'las 1'", () => {
    const [out] = rankOptions([byId(options(), "opt-caucion")], ctx);
    expect(out.explanation).not.toContain("de las 1");
    expect(out.explanation).toContain("Es la única opción que pudimos comparar");
    expect(out.explanation.endsWith("antes de impuestos.")).toBe(true);
  });

  it("a igual resultado, el conservador penaliza el riesgo alto y el agresivo no", () => {
    const caucion = byId(options(), "opt-caucion");
    const risky: Option = { ...caucion, id: "opt-risky", riskLevel: "alto" };
    const input = [risky, caucion];

    const conservador = rankOptions(input, { profile: "conservador", mep: MOCK_MEP });
    expect(conservador.map((o) => o.id)).toEqual(["opt-caucion", "opt-risky"]);

    const agresivo = rankOptions(input, { profile: "agresivo", mep: MOCK_MEP });
    expect(agresivo.map((o) => o.id)).toEqual(["opt-risky", "opt-caucion"]);
  });

  it("el riesgo no pasa por encima de un mejor resultado", () => {
    const [lecap, caucion] = options();
    const riskyLecap: Option = { ...lecap, riskLevel: "alto" };
    const ranked = rankOptions([caucion, riskyLecap], { profile: "conservador", mep: MOCK_MEP });
    expect(ranked[0].id).toBe("opt-lecap-t15e7");
  });
});
