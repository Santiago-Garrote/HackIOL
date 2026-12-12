import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse, StressResponse } from "../src/contracts.js";
import { FixtureMcpClient } from "../src/mcp/fixture-client.js";
import type { Crisis } from "../src/stress/crises.js";
import { FIXTURE_CRISES, discoverAs, withAssetInfo } from "./stress-fakes.js";

/**
 * Modo fixture (#M1-S7): las ventanas de `FIXTURE_CRISES` tienen sus `get_price_history` grabados
 * en `fixtures/mcp/`. La búsqueda del antecedente se inyecta (`discover`), así que no hay red.
 */
const appFor = (c: Crisis) => createApp({ config: loadConfig({}), mcp: withAssetInfo(), discover: discoverAs(c) });

const post = (app: ReturnType<typeof createApp>, path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeAll(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("POST /stress en modo fixture para cada ventana grabada", () => {
  it.each(FIXTURE_CRISES.map((c) => [c.id, c] as const))("%s: cartera", async (id, crisis) => {
    const res = await post(appFor(crisis), "/stress", { headline: `Titular parecido a ${crisis.name}`, profile: "moderado" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.analog?.id).toBe(id);
    expect(body.noPrecedent).toBe(false);
    // Las 6 posiciones de la cartera aparecen (medidas, por proxy o "sin datos"); al menos una se mueve.
    expect(body.impacts.length).toBe(6);
    expect(body.impacts.some((i) => i.shockPct !== 0)).toBe(true);
  });

  it.each(FIXTURE_CRISES.map((c) => [c.id, c] as const))("%s: opciones del Recomendador", async (id, crisis) => {
    const app = appFor(crisis);
    const rec = (await (await post(app, "/recommend", { text: "Tengo $1.000.000 para 30 días", profile: "moderado" })).json()) as RecommendResponse;
    const ids = rec.options.map((o) => o.id);
    const res = await post(app, "/stress", { headline: `Titular parecido a ${crisis.name}`, profile: "moderado", optionIds: ids });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StressResponse;
    expect(body.analog?.id).toBe(id);
    expect(body.impacts.length).toBe(ids.length);
    const mep = rec.options.find((o) => o.kind === "mep");
    if (mep) expect(body.impacts.find((i) => i.label.startsWith(mep.title))!.shockPct).not.toBe(0);
  });
});
