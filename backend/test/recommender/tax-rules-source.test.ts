import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Option } from "../../src/contracts.js";
import { recommend } from "../../src/recommender/index.js";
import { loadTaxRules, resetTaxRulesCache } from "../../src/recommender/tax-rules-source.js";
import { applyTaxes, TAX_KINDS } from "../../src/recommender/taxes.js";
import { flushPersists, kv, MemoryKvStore, useKv } from "../../src/storage/kv.js";
import { getTrace } from "../../src/traces/store.js";
import { unitFixtures } from "../unit-fixtures.js";

beforeEach(() => {
  // Sin key: nunca hay llamadas reales a la red, aunque el entorno tenga una.
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
  resetTaxRulesCache();
  useKv(new MemoryKvStore());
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
    lecap: { rate: 0, assumption: "sin norma no tiene que pasar la validación", source: URL_ARCA },
    inventado: { rate: 0, assumption: "una clave que no existe en la lista de instrumentos", basis: "Ley X" },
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

describe("loadTaxRules: reglas de impuestos solo de internet, persistidas en el KV", () => {
  it("sin IA ni reglas guardadas: ninguna regla, motivo sin-ia, sin llamar a la red", async () => {
    const fetchImpl = fakeFetch(VALID);
    const r = await loadTaxRules({ fetchImpl });
    expect(r.source).toBe("ninguna");
    expect(r.reason).toBe("sin-ia");
    expect(r.rules).toEqual({});
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reglas válidas de internet se usan; las inválidas, sin norma o desconocidas quedan sin estimar", async () => {
    const fetchImpl = fakeFetch("```json\n" + VALID + "\n```");
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl });
    expect(r.source).toBe("internet");
    expect(r.fromInternet.sort()).toEqual(["caucion", "fci"]);
    expect(r.missing.sort()).toEqual(["bono_ars", "bono_usd", "lecap", "mep"]);
    expect(r.rules.fci).toMatchObject({ rate: 0.05, basis: "Ley 20.628 art. 98", sourceUrl: URL_ARCA });
    expect(r.rules.fci?.fetchedAt).toBeTruthy();
    expect(r.rules.bono_usd).toBeUndefined();
    expect(r.rules.lecap).toBeUndefined();
    expect((r.rules as Record<string, unknown>).inventado).toBeUndefined();
    expect(r.citations).toEqual([{ url: URL_ARCA, title: "ARCA" }]);

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.tools[0]).toMatchObject({ type: "web_search_20250305", name: "web_search" });
    for (const kind of Object.keys(TAX_KINDS)) expect(body.messages[0].content).toContain(`"${kind}"`);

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
    ["alícuotas absurdas", JSON.stringify({ rules: { caucion: { rate: -1, assumption: "negativa no vale nada", basis: "x" }, fci: { rate: 0.9, assumption: "noventa por ciento no vale", basis: "x" } } })],
  ])("%s → ninguna regla, motivo busqueda-fallo", async (_name, text) => {
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(text) });
    expect(r.source).toBe("ninguna");
    expect(r.reason).toBe("busqueda-fallo");
    expect(r.rules).toEqual({});
  });

  it("la API falla → ninguna regla, motivo busqueda-fallo", async () => {
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch("", 500) });
    expect(r.source).toBe("ninguna");
    expect(r.reason).toBe("busqueda-fallo");
  });

  it("las reglas guardadas en el KV se reutilizan tras un reinicio, sin IA y sin red", async () => {
    const first = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(VALID) });
    await flushPersists();
    expect(await kv().get("tax-rules", "latest")).toMatchObject({ source: "internet", fromInternet: first.fromInternet });

    resetTaxRulesCache(); // "reinicio": se pierde lo de memoria, el KV queda
    const fetchImpl = fakeFetch(VALID);
    const again = await loadTaxRules({ fetchImpl }); // sin IA
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(again).toMatchObject({ source: "internet", persisted: true, asOf: first.asOf });
    expect(again.rules.fci).toEqual(first.rules.fci);

    // Con IA y guardadas vigentes: tampoco vuelve a buscar.
    resetTaxRulesCache();
    const withAi = await loadTaxRules({ apiKey: "test-key", fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(withAi.persisted).toBe(true);
  });

  it("si la búsqueda nueva falla, usa la última guardada (vencida) en vez de dejar sin estimar", async () => {
    await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(VALID) });
    await flushPersists();
    resetTaxRulesCache();
    const r = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch("", 500), ttlMs: 0 });
    expect(r).toMatchObject({ source: "internet", persisted: true });
  });

  it("applyTaxes con una regla de internet: calcula con ella y lo dice con la fecha y la fuente", async () => {
    const loaded = await loadTaxRules({ apiKey: "test-key", fetchImpl: fakeFetch(VALID) });
    const [t] = applyTaxes([option({})], { mep: 1500 }, loaded);
    expect(t!.explanation).toContain("después de un impuesto estimado de $800,00");
    expect(t!.explanation).toContain("Regla buscada en internet el ");
    expect(t!.explanation).toContain(URL_ARCA);
  });
});

describe("recommend con reglas de impuestos", () => {
  const ask = { text: "Tengo $1.000.000 para 30 días", profile: "moderado" } as const;

  it("de internet: la traza lista las fuentes y las explicaciones lo mencionan", async () => {
    const fetchImpl = fakeFetch(VALID);
    const res = await recommend(ask, unitFixtures(), {
      loadTaxRules: () => loadTaxRules({ apiKey: "test-key", fetchImpl }),
    });
    const step = getTrace(res.traceId)!.steps.find((s) => s.step === "data" && s.summary.startsWith("Reglas de impuestos"))!;
    expect(step.summary).toContain("internet");
    expect(step.summary).toContain(URL_ARCA);
    expect(step.summary).toContain("sin estimar: ");
    expect(step.detail).toMatchObject({ taxRules: { source: "internet", citations: [{ url: URL_ARCA }] } });
    const caucion = res.options.find((o) => o.kind === "caucion");
    expect(caucion?.explanation).toContain("Regla buscada en internet el ");
    // Búsqueda parcial: LECAP no vino → sin estimar.
    const lecap = res.options.find((o) => o.kind === "lecap");
    expect(lecap?.risks.some((r) => r.startsWith("Impuestos sin estimar"))).toBe(true);
  });

  it("sin IA: todas sin estimar, explicado en la traza, y el ranking es en bruto", async () => {
    const res = await recommend(ask, unitFixtures());
    const step = getTrace(res.traceId)!.steps.find((s) => s.step === "data" && s.summary.startsWith("Impuestos sin estimar"))!;
    expect(step.summary).toContain("no hay IA configurada");
    for (const o of res.options) {
      expect(o.risks).toContain("Impuestos sin estimar: no hay IA configurada para buscar la normativa vigente en internet.");
      expect(o.explanation).not.toContain("Regla buscada en internet");
    }
    const decision = getTrace(res.traceId)!.steps.find((s) => s.step === "decision")!;
    expect((decision.detail as { taxes: string }).taxes).toContain("en bruto");
  });

  it("el ranking no premia a la opción sin estimar: es el mismo con o sin impuestos", async () => {
    const taxed = await recommend(ask, unitFixtures(), {
      loadTaxRules: async () => ({
        rules: { caucion: { rate: 0.5, assumption: "alícuota alta de prueba", basis: "Ley X", sourceUrl: URL_ARCA, fetchedAt: "2026-12-12T00:00:00Z" } },
        source: "internet",
        citations: [],
        asOf: "2026-12-12T00:00:00Z",
        fromInternet: ["caucion"],
        missing: [],
      }),
    });
    const untaxed = await recommend(ask, unitFixtures());
    expect(taxed.options.map((o) => o.kind)).toEqual(untaxed.options.map((o) => o.kind));
  });
});
