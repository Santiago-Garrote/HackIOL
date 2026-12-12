import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Option } from "../../src/contracts.js";
import { recommend } from "../../src/recommender/index.js";
import { loadTaxRules, resetTaxRulesCache } from "../../src/recommender/tax-rules-source.js";
import { applyTaxes, TAX_RULES } from "../../src/recommender/taxes.js";
import { getTrace } from "../../src/traces/store.js";
import { unitFixtures } from "../unit-fixtures.js";

beforeEach(() => {
  // Sin key: nunca hay llamadas reales a la red, aunque el entorno tenga una.
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  resetTaxRulesCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const URL_ARCA = "https://www.arca.gob.ar/gananciasYBienes/ganancias/renta-financiera";

/** Respuesta de la Messages API con un bloque de texto y sus citas. */
function fakeFetch(text: string, status = 200) {
  const body = {
    content: [
      { type: "server_tool_use", id: "x", name: "web_search", input: { query: "renta financiera" } },
      { type: "text", text, citations: [{ type: "web_search_result_location", url: URL_ARCA, title: "ARCA" }] },
    ],
  };
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch & {
    mock: { calls: [string, RequestInit][] };
  };
}

const VALID = JSON.stringify({
  rules: {
    caucion: {
      rate: 0,
      assumption: "el interés de una caución en pesos está exento de Ganancias para personas humanas residentes",
      basis: "Ley 20.628 art. 26 inc. h",
      source: URL_ARCA,
    },
    fci: { rate: 0.05, assumption: "el rescate de cuotapartes paga 5% sobre la ganancia", basis: "Ley 20.628 art. 98" },
    bono_usd: { rate: 7, assumption: "alícuota absurda que no tiene que pasar la validación" },
    inventado: { rate: 0, assumption: "una clave que no existe en la tabla fija" },
  },
});

function option(over: Partial<Option>): Option {
  return {
    id: "opt",
    kind: "fci",
    instrument: "x",
    title: "FCI",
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

describe("loadTaxRules: reglas de impuestos de internet con fallback a la tabla fija", () => {
  it("sin key: la tabla fija, sin llamar a la red", async () => {
    const fetchImpl = fakeFetch(VALID);
    const r = await loadTaxRules({ fetchImpl });
    expect(r.source).toBe("fija");
    expect(r.rules).toBe(TAX_RULES);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reglas válidas de internet se usan; las inválidas o desconocidas quedan con la fija", async () => {
    const fetchImpl = fakeFetch("```json\n" + VALID + "\n```");
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl });
    expect(r.source).toBe("internet");
    expect(r.fromInternet.sort()).toEqual(["caucion", "fci"]);
    expect(r.rules.fci).toMatchObject({ rate: 0.05, basis: "Ley 20.628 art. 98", sourceUrl: URL_ARCA });
    expect(r.rules.fci?.fetchedAt).toBeTruthy();
    expect(r.rules.bono_usd).toEqual(TAX_RULES.bono_usd);
    expect(r.rules.lecap).toEqual(TAX_RULES.lecap);
    expect((r.rules as Record<string, unknown>).inventado).toBeUndefined();
    expect(r.citations).toEqual([{ url: URL_ARCA, title: "ARCA" }]);

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.tools[0]).toMatchObject({ type: "web_search_20250305", name: "web_search" });
    for (const kind of Object.keys(TAX_RULES)) expect(body.messages[0].content).toContain(`"${kind}"`);

    // Cache: la segunda vez no vuelve a la red.
    await loadTaxRules({ apiKey: "test-key", fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("una sola request en vuelo a la vez", async () => {
    const fetchImpl = fakeFetch(VALID);
    const [a, b] = await Promise.all([
      loadTaxRules({ apiKey: "test-key", fetchImpl }),
      loadTaxRules({ apiKey: "test-key", fetchImpl }),
    ]);
    expect(a).toBe(b);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["JSON inválido", "no encontré nada {roto"],
    ["alícuotas absurdas", JSON.stringify({ rules: { caucion: { rate: -1, assumption: "negativa no vale nada" }, fci: { rate: 0.9, assumption: "noventa por ciento no vale" } } })],
  ])("%s → tabla fija", async (_name, text) => {
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(text) });
    expect(r.source).toBe("fija");
    expect(r.rules).toBe(TAX_RULES);
  });

  it("la API falla → tabla fija", async () => {
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch("", 500) });
    expect(r.source).toBe("fija");
  });

  it("applyTaxes con una regla de internet: calcula con ella y lo dice con la fecha y la fuente", async () => {
    const loaded = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(VALID) });
    const [t] = applyTaxes([option({})], { mep: 1500 }, loaded.rules);
    expect(t!.explanation).toContain("después de un impuesto estimado de $800,00");
    expect(t!.explanation).toContain("Regla buscada en internet el ");
    expect(t!.explanation).toContain(URL_ARCA);
    // Con la tabla fija, sin mención a internet (igual que antes).
    const [f] = applyTaxes([option({})], { mep: 1500 });
    expect(f!.explanation).not.toContain("internet");
  });
});

describe("recommend con reglas de impuestos", () => {
  it("de internet: la traza lista las fuentes y las explicaciones lo mencionan", async () => {
    const fetchImpl = fakeFetch(VALID);
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, unitFixtures(), {
      loadTaxRules: () => loadTaxRules({ apiKey: "test-key", fetchImpl }),
    });
    const step = getTrace(res.traceId)!.steps.find((s) => s.step === "data" && s.summary.startsWith("Reglas de impuestos"))!;
    expect(step.summary).toContain("internet");
    expect(step.summary).toContain(URL_ARCA);
    expect(step.detail).toMatchObject({ taxRules: { source: "internet", citations: [{ url: URL_ARCA }] } });
    const caucion = res.options.find((o) => o.kind === "caucion");
    expect(caucion?.explanation).toContain("Regla buscada en internet el ");
  });

  it("sin key: regla fija en la traza y explicaciones como siempre", async () => {
    const res = await recommend({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }, unitFixtures());
    const step = getTrace(res.traceId)!.steps.find((s) => s.step === "data" && s.summary.startsWith("Reglas de impuestos"))!;
    expect(step.summary).toContain("regla fija");
    for (const o of res.options) expect(o.explanation).not.toContain("internet");
  });
});
