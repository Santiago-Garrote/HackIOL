import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse, StressResponse } from "../src/contracts.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import { CRISES } from "../src/stress/crises.js";

/**
 * Modo fixture (#M1-S7): cada crisis del catálogo tiene sus `get_price_history` grabados en
 * `fixtures/mcp/`, así que `/stress` responde sin cuenta para cualquier titular con análogo.
 */
const app = createApp({ config: loadConfig({}), mcp: new FixtureMcpClient() });

const post = (path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeAll(() => {
  // Clasificador por palabras clave: sin red y determinístico.
  vi.stubEnv("ANTHROPIC_API_KEY", "");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Un titular por crisis que el clasificador por palabras clave lleva a ese id. */
const HEADLINES: Record<string, string> = {
  "cepo-2015": "Levantan el cepo cambiario",
  "corrida-2018": "Corrida cambiaria y vuelta al FMI",
  "paso-2019": "Sorpresa electoral en las PASO: reperfilan la deuda",
  "elecciones-2021": "Derrota oficialista en las legislativas",
  "paso-2023": "Milei gana las PASO y el BCRA devalúa",
  "devaluacion-2023": "Devaluación del 50% y ajuste fiscal del nuevo gobierno",
};

describe("POST /stress en modo fixture para todas las crisis del catálogo", () => {
  it("hay un titular de prueba por cada crisis", () => {
    expect(Object.keys(HEADLINES).sort()).toEqual(CRISES.map((c) => c.id).sort());
  });

  it.each(CRISES.map((c) => [c.id, HEADLINES[c.id]] as const))("%s: cartera", async (id, headline) => {
    const res = await post("/stress", { headline, profile: "moderado" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.analog?.id).toBe(id);
    expect(body.noPrecedent).toBe(false);
    // Las 6 posiciones de la cartera se miden (directo o por proxy); al menos una se mueve.
    expect(body.impacts.length).toBe(6);
    expect(body.impacts.some((i) => i.shockPct !== 0)).toBe(true);
  });

  it.each(CRISES.map((c) => [c.id, HEADLINES[c.id]] as const))("%s: opciones del Recomendador", async (id, headline) => {
    const rec = (await (await post("/recommend", { text: "Tengo $1.000.000 para 30 días", profile: "moderado" })).json()) as RecommendResponse;
    const ids = rec.options.map((o) => o.id);
    const res = await post("/stress", { headline, profile: "moderado", optionIds: ids });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.analog?.id).toBe(id);
    expect(body.impacts.length).toBe(ids.length);
    const mep = rec.options.find((o) => o.kind === "mep");
    if (mep) expect(body.impacts.find((i) => i.label.startsWith(mep.title))!.shockPct).not.toBe(0);
  });

  it('"el dólar salta 30%" (ejemplo del frontend) responde 200 con impactos', async () => {
    const res = await post("/stress", { headline: "el dólar salta 30%", profile: "moderado" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.analog?.id).toBe("paso-2023");
    expect(body.impacts.some((i) => i.shockPct !== 0)).toBe(true);
  });
});
