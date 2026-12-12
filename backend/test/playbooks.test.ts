import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { RecommendResponse, Trace } from "../src/contracts.js";
import { toolCalls, traceToPlaybook } from "../src/playbooks/export.js";
import { fakeMcp } from "./helpers/fake-mcp.js";
import { RECOMMEND_HANDLERS } from "./helpers/iol-samples.js";

const trace: Trace = {
  id: "trace_test",
  kind: "recommend",
  createdAt: "2026-12-12T15:00:00.000Z",
  links: [],
  steps: [
    { step: "trigger", at: "t", summary: '"Tengo $1M para 30 días" · perfil moderado', detail: { text: "Tengo $1M para 30 días" } },
    { step: "data", at: "t", summary: "Tasa de caución", detail: { tool: "get_caucion_rate", input: { days: 30, currency: "ARS" } } },
    { step: "data", at: "t", summary: "validate_caucion no informó comisiones", detail: { valid: true } },
    { step: "data", at: "t", summary: "Precios", detail: { tools: ["get_price_history"] } },
    { step: "alternatives", at: "t", summary: "LECAP descartada: ninguna vence cerca de 30 días" },
    { step: "decision", at: "t", summary: "Primera: Caución a 30 días, porque rinde más" },
  ],
};

describe("traceToPlaybook", () => {
  it("lista las tools de IOL en orden con sus argumentos", () => {
    expect(toolCalls(trace)).toEqual([
      { tool: "get_caucion_rate", args: { days: 30, currency: "ARS" } },
      { tool: "validate_caucion" },
      { tool: "get_price_history" },
    ]);
  });

  it("incluye pedido, tools, regla de decisión y recaudos", () => {
    const md = traceToPlaybook(trace);
    expect(md).toContain("# Playbook: Dónde pongo $X por N días");
    expect(md).toContain("> Tengo $1M para 30 días");
    expect(md).toContain('1. `get_caucion_rate` con `{"days":30,"currency":"ARS"}`');
    expect(md.indexOf("`get_caucion_rate`")).toBeLessThan(md.indexOf("`validate_caucion`"));
    expect(md).toContain("**Decisión:** Primera: Caución a 30 días");
    expect(md).toContain("LECAP descartada");
    expect(md).toMatch(/validate_\*/);
    expect(md).toMatch(/Nunca llames a `accept_ddjj` sin el sí explícito/);
    expect(md).toContain("No es asesoramiento financiero");
  });

  it("sin llamadas registradas usa las tools por defecto del flujo", () => {
    const md = traceToPlaybook({ ...trace, kind: "stress", steps: [] });
    expect(md).toContain("`get_portfolio`");
    expect(md).toContain("(la traza no registró el pedido)");
  });
});

describe("GET /traces/:id/playbook", () => {
  const app = createApp({ config: loadConfig({}), mcp: fakeMcp({ ...RECOMMEND_HANDLERS }) });

  it("devuelve el playbook de una recomendación en text/markdown", async () => {
    const rec = await app.request("/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Tengo $1.000.000 para 30 días", profile: "moderado" }),
    });
    const { traceId } = (await rec.json()) as RecommendResponse;

    const res = await app.request(`/traces/${traceId}/playbook`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    const md = await res.text();
    expect(md).toContain("Tengo $1.000.000 para 30 días");
    expect(md).toContain("No es asesoramiento financiero");
  });

  it("404 si la traza no existe", async () => {
    const res = await app.request("/traces/nope/playbook");
    expect(res.status).toBe(404);
  });
});

describe("traza v3 (traces/types.ts)", () => {
  it("lee trigger.input y data.calls", () => {
    const md = traceToPlaybook({
      id: "t3",
      kind: "recommend",
      createdAt: "x",
      steps: [
        { step: "trigger", summary: "pedido", detail: { source: "user", input: "Tengo 500k para 7 días" } },
        { step: "data", summary: "datos", detail: { calls: [{ tool: "get_caucion_rate", input: { days: 7 }, at: "x" }] } },
      ],
    });
    expect(md).toContain("> Tengo 500k para 7 días");
    expect(md).toContain('`get_caucion_rate` con `{"days":7}`');
  });
});
