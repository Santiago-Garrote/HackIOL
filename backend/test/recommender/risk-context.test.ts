import { describe, expect, it } from "vitest";
import type { Option, RiskContext } from "../../src/contracts.js";
import { HttpError } from "../../src/http-error.js";
import { MOCK_MEP, mockOptions } from "../../src/mocks/fixtures.js";
import { recommend } from "../../src/recommender/index.js";
import { rankOptions } from "../../src/recommender/ranker.js";
import { parseRiskContext, rankWithRiskContext } from "../../src/recommender/risk-context.js";
import { getTrace, startTrace } from "../../src/traces/store.js";
import { unitFixtures } from "../unit-fixtures.js";

const ctx = { profile: "moderado" as const, mep: MOCK_MEP };
const options = () => mockOptions(1_000_000, 30, "trace-test");

const devaluation: RiskContext = {
  analogId: "devaluacion-2018",
  analogName: "la devaluación de 2018",
  noPrecedent: false,
  shocks: { caucion: -0.47, lecap: -0.4, mep: 0.05 },
};

/** Dos opciones con los mismos números y riesgo, que solo difieren en `kind`. */
function twins(): [Option, Option] {
  const caucion = options().find((o) => o.kind === "caucion")!;
  return [
    { ...caucion, id: "a-caucion" },
    { ...caucion, id: "b-lecap", kind: "lecap" },
  ];
}

describe("rankWithRiskContext", () => {
  it("sin riskContext es igual a rankOptions y no agrega pasos", () => {
    const trace = startTrace("recommend");
    expect(rankWithRiskContext(options(), ctx, undefined, trace.id)).toEqual(rankOptions(options(), ctx));
    expect(getTrace(trace.id)!.steps).toHaveLength(0);
  });

  it("suma a cada opción la línea del análogo en risks y en explanation", () => {
    const trace = startTrace("recommend");
    const ranked = rankWithRiskContext(options(), ctx, devaluation, trace.id);
    const caucion = ranked.find((o) => o.kind === "caucion")!;
    const mep = ranked.find((o) => o.kind === "mep")!;
    const line = "Si se repite la devaluación de 2018, esta opción perdería 47% de su valor.";
    expect(caucion.risks.at(-1)).toBe(line);
    expect(caucion.explanation.endsWith(line)).toBe(true);
    expect(mep.risks.at(-1)).toBe("Si se repite la devaluación de 2018, esta opción ganaría 5% de valor.");
  });

  it("no toca ningún número de IOL", () => {
    const strip = ({ risks: _r, explanation: _e, ...rest }: Option) => rest;
    const trace = startTrace("recommend");
    const plain = rankOptions(options(), ctx).map(strip);
    const withRisk = rankWithRiskContext(options(), ctx, devaluation, trace.id).map(strip);
    expect(withRisk).toEqual(plain);
  });

  it("a igual resultado y riesgo, va primero la que menos perdería", () => {
    const [a, b] = twins();
    expect(rankOptions([a, b], ctx).map((o) => o.id)).toEqual(["a-caucion", "b-lecap"]);
    const trace = startTrace("recommend");
    const shocks: RiskContext = { ...devaluation, shocks: { caucion: -0.47, lecap: -0.1 } };
    expect(rankWithRiskContext([a, b], ctx, shocks, trace.id).map((o) => o.id)).toEqual(["b-lecap", "a-caucion"]);
  });

  it("con noPrecedent lo aclara y no cambia el orden", () => {
    const [a, b] = twins();
    const trace = startTrace("recommend");
    const rc: RiskContext = { ...devaluation, noPrecedent: true, shocks: { caucion: -0.47, lecap: -0.1 } };
    const ranked = rankWithRiskContext([a, b], ctx, rc, trace.id);
    expect(ranked.map((o) => o.id)).toEqual(["a-caucion", "b-lecap"]);
    expect(ranked[0]!.risks.at(-1)).toContain("el stress test no encontró un precedente parecido");
    const step = getTrace(trace.id)!.steps.at(-1)!;
    expect(step.step).toBe("reasoning");
    expect(step.detail).toMatchObject({ penalized: false });
  });

  it("sin shock para un tipo lo dice", () => {
    const trace = startTrace("recommend");
    const ranked = rankWithRiskContext(options(), ctx, { ...devaluation, shocks: {} }, trace.id);
    expect(ranked[0]!.risks.at(-1)).toContain("no tenemos un shock estimado");
  });

  it("registra un paso reasoning en la traza", () => {
    const trace = startTrace("recommend");
    rankWithRiskContext(options(), ctx, devaluation, trace.id);
    const step = getTrace(trace.id)!.steps.at(-1)!;
    expect(step.step).toBe("reasoning");
    expect(step.summary).toContain("la devaluación de 2018");
    expect(step.detail).toMatchObject({ penalized: true, riskContext: devaluation });
    expect((step.detail as { steps: string[] }).steps).toHaveLength(4);
  });
});

describe("recommend con riskContext", () => {
  it("agrega la línea a todas las opciones y el paso reasoning, enlazando la traza del stress test", async () => {
    const stress = startTrace("stress");
    const res = await recommend(
      { text: "Tengo $1.000.000 para 30 días", profile: "moderado", fromTraceId: stress.id, riskContext: devaluation },
      unitFixtures(),
    );
    expect(res.options.length).toBeGreaterThan(0);
    // La línea del stress test va en cada opción (después puede ir la de impuestos sin estimar).
    for (const o of res.options) expect(o.risks.some((r) => /^Si se repite la devaluación de 2018, esta opción /.test(r))).toBe(true);
    const trace = getTrace(res.traceId)!;
    expect(trace.links).toEqual([stress.id]);
    expect(trace.steps.some((s) => s.step === "reasoning")).toBe(true);
  });
});

describe("parseRiskContext", () => {
  it("ausente → undefined", () => {
    expect(parseRiskContext(undefined)).toBeUndefined();
    expect(parseRiskContext(null)).toBeUndefined();
  });

  it("acepta el formato del contrato", () => {
    expect(parseRiskContext(devaluation)).toEqual(devaluation);
  });

  it("mal formado → 400", () => {
    expect(() => parseRiskContext({ ...devaluation, analogName: "" })).toThrow(HttpError);
    expect(() => parseRiskContext({ ...devaluation, noPrecedent: "no" })).toThrow(HttpError);
    expect(() => parseRiskContext({ ...devaluation, shocks: { caucion: "-47%" } })).toThrow(HttpError);
    expect(() => parseRiskContext("devaluación")).toThrow(HttpError);
  });
});
