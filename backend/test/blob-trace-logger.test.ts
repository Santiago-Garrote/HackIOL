import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { fakeMcp } from "./helpers/fake-mcp.js";
import { BlobTraceLogger, type BlobContainer } from "../src/traces/index.js";

/** Doble de un container de blobs: un Map, como si fuera el storage que sobrevive al proceso. */
function memoryContainer(blobs = new Map<string, string>()): BlobContainer {
  return {
    read: async (name) => blobs.get(name),
    write: async (name, body) => void blobs.set(name, body),
    list: async () => [...blobs.keys()],
  };
}

describe("BlobTraceLogger", () => {
  it("writes one JSON blob per trace and reads it back", async () => {
    const blobs = new Map<string, string>();
    const log = new BlobTraceLogger(memoryContainer(blobs), () => "2026-12-12T12:00:00.000Z");
    const t = await log.start("recommend");
    await log.addStep(t.id, { step: "trigger", summary: "Pedido", detail: { source: "user", input: "$1M 30 días" } });
    await log.addStep(t.id, { step: "decision", summary: "Caución", detail: { chosenId: "caucion-30" } });

    expect([...blobs.keys()]).toEqual([`${t.id}.json`]);
    const got = await log.get(t.id);
    expect(got?.steps.map((s) => s.step)).toEqual(["trigger", "decision"]);
    expect(got?.steps[0].at).toBe("2026-12-12T12:00:00.000Z");
  });

  it("a new instance reads traces written by a previous one (restart)", async () => {
    const blobs = new Map<string, string>();
    const before = new BlobTraceLogger(memoryContainer(blobs));
    const a = await before.start("stress");
    const b = await before.start("execute", { links: [{ traceId: a.id, relation: "derived_from" }] });
    await before.link(a.id, { traceId: b.id, relation: "led_to" });
    await before.addStep(b.id, { step: "outcome", summary: "Orden enviada", detail: { orderId: "1" } });

    const after = new BlobTraceLogger(memoryContainer(blobs));
    expect((await after.get(a.id))?.links).toEqual([{ traceId: b.id, relation: "led_to" }]);
    expect((await after.get(b.id))?.steps.map((s) => s.summary)).toEqual(["Orden enviada"]);
    expect(await after.list({ kind: "execute" })).toHaveLength(1);
    expect(await after.list()).toHaveLength(2);
  });

  it("keeps concurrent steps and rejects unknown traces", async () => {
    const log = new BlobTraceLogger(memoryContainer());
    const t = await log.start("stress");
    await Promise.all(
      ["a", "b", "c"].map((summary) => log.addStep(t.id, { step: "reasoning", summary })),
    );
    expect((await log.get(t.id))?.steps.map((s) => s.summary)).toEqual(["a", "b", "c"]);
    expect(await log.get("nope")).toBeUndefined();
    await expect(log.addStep("nope", { step: "reasoning", summary: "x" })).rejects.toThrow();
  });

  it("the app persists route traces and serves ones only the container has", async () => {
    const blobs = new Map<string, string>();
    const config = loadConfig({});
    const app = createApp({ config, mcp: fakeMcp({}), traces: new BlobTraceLogger(memoryContainer(blobs)) });
    try {
      const res = await app.request("/rules/fire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule: { id: "ociosa", name: "Plata ociosa a caución", description: "x" },
          profile: "moderado",
          balance: { ars: 1_000_000, usd: 0 },
          steps: ["Hay plata ociosa"],
          proposal: { id: "o1", title: "Caución a 1 día", instrument: "caucion" },
        }),
      });
      const { traceId } = (await res.json()) as { traceId: string };
      await new Promise((r) => setTimeout(r, 0));
      const saved = JSON.parse(blobs.get(`${traceId}.json`)!);
      expect(saved.steps.length).toBeGreaterThan(0);

      // Una traza de antes del reinicio: no está en memoria, solo en el container.
      blobs.set("trace-old.json", JSON.stringify({ ...saved, id: "trace-old" }));
      const got = await app.request("/traces/trace-old");
      expect(got.status).toBe(200);
      expect(await got.json()).toEqual({ ...saved, id: "trace-old" });
      expect((await app.request("/traces/trace-nope")).status).toBe(404);
    } finally {
      createApp({ config, mcp: fakeMcp({}) }); // deja de persistir para los demás tests
    }
  });
});

describe("loadConfig traceStore", () => {
  it("uses Azure only when the connection string is set", () => {
    expect(loadConfig({}).traceStore).toEqual({ kind: "memory" });
    expect(loadConfig({ AZURE_STORAGE_CONNECTION_STRING: "x" }).traceStore).toEqual({
      kind: "azure",
      connectionString: "x",
      container: "traces",
    });
    expect(loadConfig({ AZURE_STORAGE_CONNECTION_STRING: "x", TRACE_CONTAINER: "t2" }).traceStore).toMatchObject({ container: "t2" });
  });
});
