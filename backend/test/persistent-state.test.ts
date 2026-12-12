import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse, StandingRule, StressResponse, Trace } from "../src/contracts.js";
import { forgetLocalOptions, getRememberedOption, OPTION_TTL_MS, rememberOptions } from "../src/recommender/store.js";
import { BlobKvStore, flushPersists, MemoryKvStore, useKv, type KvStore } from "../src/storage/kv.js";
import { forgetLocalCrises, getCrisis, loadDiscoveredCrises, rememberCrisis, type Crisis } from "../src/stress/crises.js";
import { forgetLocalTraces } from "../src/traces/store.js";
import type { BlobContainer } from "../src/traces/blob-logger.js";
import { fakeMcp } from "./helpers/fake-mcp.js";
import { PORTFOLIO, RECOMMEND_HANDLERS } from "./helpers/iol-samples.js";

/** IOL falso: lo justo para recomendar y leer la cartera. */
const iol = () => fakeMcp({ ...RECOMMEND_HANDLERS, get_portfolio: () => PORTFOLIO });

/** Doble del container de Azure Blob, sin red. */
function fakeContainer(): BlobContainer & { blobs: Map<string, string> } {
  const blobs = new Map<string, string>();
  return {
    blobs,
    async read(name) {
      return blobs.get(name);
    },
    async write(name, body) {
      blobs.set(name, body);
    },
    async list() {
      return [...blobs.keys()];
    },
  };
}

// Sin IA: /stress responde noPrecedent sin red.
beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_CLI", "");
});
afterEach(() => vi.unstubAllEnvs());

const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Como un reinicio del contenedor: se pierde todo lo de memoria del proceso, queda el KV. */
async function restart(kv: KvStore) {
  await flushPersists();
  forgetLocalOptions();
  forgetLocalTraces();
  forgetLocalCrises();
  return createApp({ config: loadConfig({}), mcp: iol(), kv });
}

const RULE: StandingRule = { id: "regla-1", template: "caucion_ociosa", keepArs: 2_000_000, enabled: true, createdAt: "2026-12-12T12:00:00.000Z" };

describe.each([
  ["memoria", () => new MemoryKvStore()],
  ["Azure Blob (container falso)", () => new BlobKvStore(fakeContainer())],
])("KvStore en %s", (_name, make) => {
  it("get/put/list por espacio de nombres, list en orden de clave descendente y con límite", async () => {
    const kv = make();
    expect(await kv.get("a", "x")).toBeUndefined();
    await kv.put("a", "2026-01-01~x", { n: 1 });
    await kv.put("a", "2026-03-01~z", { n: 3 });
    await kv.put("a", "2026-02-01~y", { n: 2 });
    await kv.put("b", "otro", { n: 9 });
    expect(await kv.get("a", "2026-01-01~x")).toEqual({ n: 1 });
    expect(await kv.list("a")).toEqual([{ n: 3 }, { n: 2 }, { n: 1 }]);
    expect(await kv.list("a", { limit: 2 })).toEqual([{ n: 3 }, { n: 2 }]);
    expect(await kv.list("c")).toEqual([]);
  });
});

describe("estado persistente: un reinicio no pierde nada", () => {
  it("opción recomendada, trazas y reglas sobreviven a un reinicio", async () => {
    const kv = new BlobKvStore(fakeContainer());
    const app1 = createApp({ config: loadConfig({}), mcp: iol(), kv });

    const rec = (await (await app1.request("/recommend", json({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }))).json()) as RecommendResponse;
    const put = await app1.request("/rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify([RULE]) });
    expect(put.status).toBe(200);

    const app2 = await restart(kv);

    // La opción sigue: /stress con optionIds no da 404.
    const stress = await app2.request("/stress", json({ headline: "Sorpresa electoral en las PASO", profile: "moderado", optionIds: [rec.options[0].id] }));
    expect(stress.status).toBe(200);
    const body = (await stress.json()) as StressResponse;

    // La traza de la recomendación se lista y se puede pedir.
    const list = (await (await app2.request("/traces")).json()) as Trace[];
    expect(list.map((t) => t.id)).toEqual(expect.arrayContaining([rec.traceId, body.traceId]));
    expect(list[0].id).toBe(body.traceId);
    const trace = await app2.request(`/traces/${rec.traceId}`);
    expect(trace.status).toBe(200);
    expect(((await trace.json()) as Trace).steps.length).toBeGreaterThan(0);
    expect(((await (await app2.request("/traces?limit=1")).json()) as Trace[]).length).toBe(1);

    // Las reglas siguen.
    expect(await (await app2.request("/rules")).json()).toEqual([RULE]);
  });

  it("crisis descubierta en internet sobrevive a un reinicio", async () => {
    const kv = new MemoryKvStore();
    useKv(kv);
    const crisis: Crisis = {
      id: "tequila-1995",
      name: "Efecto Tequila",
      date: "1994-12-20",
      window: { from: "1994-12-19", to: "1995-03-31" },
      summary: "Devaluación en México.",
      tags: ["emergentes"],
    };
    rememberCrisis(crisis);
    await restart(kv);
    expect(getCrisis("tequila-1995")).toBeUndefined();
    await loadDiscoveredCrises();
    expect(getCrisis("tequila-1995")).toEqual(crisis);
  });

  it("la opción vence a las 24 h", async () => {
    useKv(new MemoryKvStore());
    const option = { id: "opt-ttl", traceId: "t" } as never;
    rememberOptions([option], 0);
    await flushPersists();
    forgetLocalOptions();
    expect(await getRememberedOption("opt-ttl", OPTION_TTL_MS)).toBeDefined();
    expect(await getRememberedOption("opt-ttl", OPTION_TTL_MS + 1)).toBeUndefined();
  });
});

describe("GET/PUT /rules", () => {
  const app = createApp({ config: loadConfig({}), mcp: iol(), kv: new MemoryKvStore() });
  const putRules = (body: unknown) => app.request("/rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("sin reglas → []", async () => {
    expect(await (await app.request("/rules")).json()).toEqual([]);
  });

  it("valida la lista", async () => {
    expect((await putRules({ rules: [] })).status).toBe(400);
    expect((await putRules([{ ...RULE, template: "otra" }])).status).toBe(400);
    expect((await putRules([{ ...RULE, keepArs: -1 }])).status).toBe(400);
    expect((await putRules([RULE, RULE])).status).toBe(400);
  });

  it("PUT reemplaza la lista completa", async () => {
    await putRules([RULE, { ...RULE, id: "regla-2" }]);
    await putRules([{ ...RULE, enabled: false }]);
    expect(await (await app.request("/rules")).json()).toEqual([{ ...RULE, enabled: false }]);
  });
});

describe("loadConfig stateStore", () => {
  it("memoria sin connection string; Azure con container `state` o STATE_CONTAINER", () => {
    expect(loadConfig({}).stateStore).toEqual({ kind: "memory" });
    expect(loadConfig({ AZURE_STORAGE_CONNECTION_STRING: "x" }).stateStore).toEqual({ kind: "azure", connectionString: "x", container: "state" });
    expect(loadConfig({ AZURE_STORAGE_CONNECTION_STRING: "x", STATE_CONTAINER: "s2" }).stateStore).toMatchObject({ container: "s2" });
  });
});
