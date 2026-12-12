import { describe, expect, it } from "vitest";
import { InMemoryTraceLogger } from "../src/traces/index.js";

describe("InMemoryTraceLogger", () => {
  it("emits steps and reads them back", async () => {
    const log = new InMemoryTraceLogger(() => "2026-12-12T12:00:00.000Z");
    const t = await log.start("recommend");
    await log.addStep(t.id, { step: "trigger", summary: "Pedido", detail: { source: "user", input: "$1M 30 días" } });
    await log.addStep(t.id, { step: "decision", summary: "Caución", detail: { chosenId: "caucion-30" } });
    const got = await log.get(t.id);
    expect(got?.steps.map((s) => s.step)).toEqual(["trigger", "decision"]);
    expect(got?.steps[0].at).toBe("2026-12-12T12:00:00.000Z");
  });

  it("links traces and filters by kind", async () => {
    const log = new InMemoryTraceLogger();
    const a = await log.start("stress");
    const b = await log.start("execute", { links: [{ traceId: a.id, relation: "derived_from" }] });
    await log.link(a.id, { traceId: b.id, relation: "led_to" });
    expect((await log.get(a.id))?.links).toEqual([{ traceId: b.id, relation: "led_to" }]);
    expect(await log.list({ kind: "execute" })).toHaveLength(1);
  });

  it("returns copies and rejects unknown traces", async () => {
    const log = new InMemoryTraceLogger();
    const t = await log.start("stress");
    (await log.get(t.id))!.steps.push({ step: "reasoning", at: "x", summary: "x" });
    expect((await log.get(t.id))?.steps).toHaveLength(0);
    expect(await log.get("nope")).toBeUndefined();
    await expect(log.addStep("nope", { step: "reasoning", summary: "x" })).rejects.toThrow();
  });
});
