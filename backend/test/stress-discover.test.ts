import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import { getCrisis } from "../src/stress/crises.js";
import { clearDiscoveryCache, discoverCrisis, toCrisis } from "../src/stress/discover.js";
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

afterEach(() => clearDiscoveryCache());

describe("descubrir crisis en internet", () => {
  it("propuesta válida → crisis registrada con fuentes", async () => {
    const d = await discoverCrisis("El gobierno no paga los bonos", { apiKey: "k", fetchImpl: fakeFetch(PROPOSAL), today: TODAY });
    expect(d?.crisis.id).toBe("web-default-2020");
    expect(d?.sources).toEqual([{ url: "https://example.com/crisis", title: "Crónica" }]);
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

  it("sin key → null; API caída → null", async () => {
    expect(await discoverCrisis("Algo nuevo", { apiKey: "" })).toBeNull();
    expect(await discoverCrisis("Algo nuevo 2", { apiKey: "k", fetchImpl: fakeFetch({}, 529) })).toBeNull();
  });
});

describe("POST /stress con antecedente de internet", () => {
  it("titular sin match en el catálogo → análogo de internet, shocks de IOL y fuentes en la traza", async () => {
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

  it("sin búsqueda disponible sigue siendo noPrecedent", async () => {
    const app = createApp({ config: loadConfig({}), mcp: new FixtureMcpClient(), discover: async () => null });
    const res = await app.request("/stress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ headline: "Messi gana otro Balón de Oro", profile: "moderado" }),
    });
    expect((await res.json()).noPrecedent).toBe(true);
  });
});
