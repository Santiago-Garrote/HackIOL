import { describe, expect, it, vi } from "vitest";
import type { StressScenario } from "../src/contracts.js";
import { buildOutlook, clip, deterministicSummary, OUTLOOK_MAX_CHARS, outlookRanges } from "../src/stress/outlook.js";

const money = (amount: number) => ({ currency: "ARS" as const, amount });

function scenario(name: string, rows: Array<[string, number]>): StressScenario {
  const impacts = rows.map(([symbol, shockPct]) => ({ label: symbol, symbol, assetClass: "Acciones", shockPct, impact: money(shockPct * 1000) }));
  const pct = rows.reduce((a, [, p]) => a + p, 0) / rows.length;
  return {
    analog: { id: name, name, date: "2019-08-12", reason: "x", summary: "y", window: { from: "2019-08-01", to: "2019-09-01" }, tone: "negativa" },
    impacts,
    total: { pct, amount: money(pct * 1000) },
  };
}

const SCENARIOS = [
  scenario("PASO 2019", [["GGAL", -0.4], ["NVDA", -0.1]]),
  scenario("Canje 2020", [["GGAL", 0.1], ["NVDA", 0.02]]),
];

function fakeAnthropic(text: string): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 })) as unknown as typeof fetch;
}

describe("clip", () => {
  it("no toca textos cortos", () => {
    expect(clip("  Corto   y claro. ", 90)).toBe("Corto y claro.");
  });

  it("corta en la última frase completa que entra", () => {
    const t = "Primera frase bastante larga para el test. Segunda frase que ya no entra en el límite.";
    expect(clip(t, 60)).toBe("Primera frase bastante larga para el test.");
  });

  it("sin frase completa, corta en una palabra con …", () => {
    const out = clip("una sola frase larguísima sin ningún punto que siga y siga hasta pasarse del límite", 40);
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it("no corta en el punto decimal de un porcentaje", () => {
    expect(clip("Se movió -18.5% y después siguió cayendo varios días más.", 30)).toMatch(/…$/);
  });
});

describe("deterministicSummary", () => {
  it("veredicto primero, corto, con lo más golpeado", () => {
    const s = deterministicSummary(SCENARIOS, outlookRanges(SCENARIOS));
    expect(s).toMatch(/^En 2 situaciones parecidas tu cartera se movió entre -25\.0% y \+6\.0%; lo más golpeado: GGAL/);
    expect(s.length).toBeLessThanOrEqual(OUTLOOK_MAX_CHARS);
  });
});

describe("buildOutlook con IA", () => {
  it("saca los avisos legales y recorta lo que se pasa del largo", async () => {
    const text =
      "En situaciones parecidas tu cartera se movió entre -25.0% y +6.0%; lo más golpeado fue GGAL. Esto no es una recomendación de inversión. " +
      "Además en la PASO 2019 GGAL cayó -40.0% y NVDA -10.0%, mientras que en el Canje 2020 GGAL subió +10.0% y NVDA +2.0%, todo medido con precios de IOL.";
    const o = await buildOutlook("algo", SCENARIOS, { apiKey: "k", fetchImpl: fakeAnthropic(text) });
    expect(o.source).toBe("ia");
    expect(o.summary).not.toMatch(/recomendaci/);
    expect(o.summary.length).toBeLessThanOrEqual(OUTLOOK_MAX_CHARS);
    expect(o.summary).toMatch(/^En situaciones parecidas/);
  });

  it("respuesta vacía o JSON → texto sin IA", async () => {
    const o = await buildOutlook("algo", SCENARIOS, { apiKey: "k", fetchImpl: fakeAnthropic('{"x": 1}') });
    expect(o.source).toBe("calculo");
  });
});
