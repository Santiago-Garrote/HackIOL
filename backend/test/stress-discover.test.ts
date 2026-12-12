import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import { forgetLocalCrises, getCrisis, rememberCrisis } from "../src/stress/crises.js";
import { clearDiscoveryCache, discoverCrisis, NO_AI_REASON, toCrisis } from "../src/stress/discover.js";
import { PASO_2019 } from "./stress-fakes.js";
import { getTrace } from "../src/traces/store.js";

const TODAY = new Date("2026-12-12T12:00:00Z");

/** Respuesta de la Messages API con búsqueda web: tool use, resultados y texto citado. */
function fakeFetch(json: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(
      JSON.stringify({
        content: [
          { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "crisis" } },
          { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
          {
            type: "text",
            text: "```json\n" + JSON.stringify(json) + "\n```",
            citations: [{ type: "web_search_result_location", url: "https://example.com/crisis", title: "Crónica" }],
          },
        ],
      }),
      { status },
    )) as typeof fetch;
}

const PROPOSAL = {
  id: "default-2020",
  name: "Default y reestructuración 2020",
  date: "2023-08-14",
  window: { from: "2023-08-11", to: "2023-08-31" },
  summary: "Prueba con una ventana que ya tiene fixtures.",
  tags: ["default", "deuda"],
  reason: "El titular habla de no pagar la deuda, como en 2020.",
};

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => {
  clearDiscoveryCache();
  forgetLocalCrises();
  vi.unstubAllEnvs();
});

const post = (app: ReturnType<typeof createApp>, headline: string) =>
  app.request("/stress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ headline, profile: "moderado" }),
  });

describe("descubrir crisis en internet", () => {
  it("propuesta válida → crisis registrada con fuentes", async () => {
    const d = await discoverCrisis("El gobierno no paga los bonos", { apiKey: "k", fetchImpl: fakeFetch(PROPOSAL), today: TODAY });
    expect(d.crisis?.id).toBe("web-default-2020");
    expect(d.crisis && d.sources).toEqual([{ url: "https://example.com/crisis", title: "Crónica" }]);
    expect(getCrisis("web-default-2020")?.window).toEqual(PROPOSAL.window);
  });

  it("fechas inválidas, futuras, viejas o ventana enorme → null", () => {
    expect(toCrisis({ ...PROPOSAL, date: "2023-13-40" }, TODAY)).toBeNull();
    expect(toCrisis({ ...PROPOSAL, window: { from: "2023-09-01", to: "2023-09-30" } }, TODAY)).toBeNull();
    expect(toCrisis({ ...PROPOSAL, date: "2027-01-05", window: { from: "2027-01-01", to: "2027-01-20" } }, TODAY)).toBeNull();
    expect(toCrisis({ ...PROPOSAL, date: "1989-07-01", window: { from: "1989-06-20", to: "1989-07-20" } }, TODAY)).toBeNull();
    expect(toCrisis({ ...PROPOSAL, window: { from: "2023-01-01", to: "2023-12-31" } }, TODAY)).toBeNull();
    expect(toCrisis({ name: null }, TODAY)).toBeNull();
  });

  it("sin IA → sin-ia con el motivo; API caída → error; IA sin antecedente → sin-antecedente", async () => {
    expect(await discoverCrisis("Algo nuevo", { apiKey: "" })).toEqual({ crisis: null, reason: NO_AI_REASON, cause: "sin-ia" });
    expect(await discoverCrisis("Algo nuevo 2", { apiKey: "k", fetchImpl: fakeFetch({}, 529) })).toMatchObject({ crisis: null, cause: "error" });
    const none = await discoverCrisis("Algo nuevo 3", { apiKey: "k", fetchImpl: fakeFetch({ name: null, reason: "Nada que ver con el mercado" }) });
    expect(none).toMatchObject({ crisis: null, cause: "sin-antecedente" });
    expect(none.reason).toContain("Nada que ver con el mercado");
  });

  it("fechas inventadas o inválidas → sin-antecedente, no se guarda nada", async () => {
    const d = await discoverCrisis("Algo", { apiKey: "k", fetchImpl: fakeFetch({ ...PROPOSAL, date: "2030-01-01" }), today: TODAY });
    expect(d).toMatchObject({ crisis: null, cause: "sin-antecedente" });
    expect(getCrisis("web-default-2020")).toBeUndefined();
  });

  it("reutiliza una crisis ya encontrada (persistida) con sus fechas guardadas, no las del modelo", async () => {
    rememberCrisis(PASO_2019);
    let prompt = "";
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      prompt = JSON.parse(String(init.body)).messages[0].content;
      return fakeFetch({ reuse: PASO_2019.id, reason: "Otra sorpresa electoral", window: { from: "1999-01-01", to: "1999-02-01" } })("");
    }) as unknown as typeof fetch;
    const d = await discoverCrisis("Sorpresa en las PASO", { apiKey: "k", fetchImpl, today: TODAY });
    expect(prompt).toContain(PASO_2019.id);
    expect(d).toMatchObject({ crisis: PASO_2019, reused: true, reason: "Otra sorpresa electoral" });
  });

  it("reuse con un id desconocido no inventa una crisis", async () => {
    const d = await discoverCrisis("X", { apiKey: "k", fetchImpl: fakeFetch({ reuse: "hiper-1989" }), today: TODAY });
    expect(d.crisis).toBeNull();
  });
});

describe("POST /stress con antecedente de internet", () => {
  it("titular → análogo de internet, shocks de IOL y fuentes en la traza", async () => {
    const app = createApp({
      config: loadConfig({}),
      mcp: new FixtureMcpClient(),
      discover: (h) => discoverCrisis(h, { apiKey: "k", fetchImpl: fakeFetch(PROPOSAL), today: TODAY }),
    });
    const res = await app.request("/stress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headline: "Messi gana otro Balón de Oro", profile: "moderado" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.noPrecedent).toBe(false);
    expect(body.analog.id).toBe("web-default-2020");
    expect(body.analog.reason).toContain("internet");
    expect(body.impacts.length).toBeGreaterThan(0);
    const reasoning = getTrace(body.traceId)!.steps.find((s) => s.step === "reasoning")!;
    expect(reasoning.detail).toMatchObject({ method: "internet", sources: [{ url: "https://example.com/crisis" }] });
  });

  it("sin IA configurada → noPrecedent con el motivo en la respuesta y la traza", async () => {
    const app = createApp({ config: loadConfig({}), mcp: new FixtureMcpClient() });
    const res = await post(app, "Sorpresa electoral en las PASO");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ noPrecedent: true, analog: null, impacts: [], noPrecedentReason: NO_AI_REASON });
    expect(body.noPrecedentReason).toContain("ANTHROPIC_API_KEY");
    const reasoning = getTrace(body.traceId)!.steps.find((s) => s.step === "reasoning")!;
    expect(reasoning.detail).toMatchObject({ cause: "sin-ia", reason: NO_AI_REASON });
  });

  it("la IA no encuentra antecedente → noPrecedent con \"no se encontró\"", async () => {
    const app = createApp({
      config: loadConfig({}),
      mcp: new FixtureMcpClient(),
      discover: (h) => discoverCrisis(h, { apiKey: "k", fetchImpl: fakeFetch({ name: null }), today: TODAY }),
    });
    const body = await (await post(app, "Messi gana otro Balón de Oro")).json();
    expect(body.noPrecedent).toBe(true);
    expect(body.noPrecedentReason).toMatch(/^No se encontró un antecedente/);
  });

  it("crisis persistida reutilizada → método memoria en la traza", async () => {
    rememberCrisis(PASO_2019);
    const app = createApp({
      config: loadConfig({}),
      mcp: new FixtureMcpClient(),
      discover: (h) => discoverCrisis(h, { apiKey: "k", fetchImpl: fakeFetch({ reuse: PASO_2019.id, reason: "Igual que 2019" }), today: TODAY }),
    });
    const body = await (await post(app, "Sorpresa electoral")).json();
    expect(body.noPrecedent).toBe(false);
    expect(body.analog).toMatchObject({ id: PASO_2019.id, date: PASO_2019.date });
    expect(body.analog.reason).toContain("búsqueda anterior");
    const reasoning = getTrace(body.traceId)!.steps.find((s) => s.step === "reasoning")!;
    expect(reasoning.detail).toMatchObject({ method: "memoria", window: PASO_2019.window });
  });
});
