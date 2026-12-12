import { describe, expect, it } from "vitest";
import type { RecommendResponse } from "../../src/contracts.js";
import type { McpClient } from "../../src/mcp/types.js";
import { iolHandlers } from "./iol.js";
import { buildCaucionOption } from "../../src/recommender/options/caucion.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

type Intent = RecommendResponse["intent"];

const ars = (amount: number, termDays: number): Intent => ({ amount: { currency: "ARS", amount }, termDays });

/** Respuestas de IOL de ejemplo (`iol.ts`); falla si alguien intenta ejecutar algo. */
class GuardedClient implements McpClient {
  calls: string[] = [];
  constructor(private readonly overrides: Record<string, (args: Record<string, unknown>) => unknown> = {}) {}
  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (name.startsWith("place_") || name === "accept_ddjj") throw new Error(`El Recomendador no puede llamar a ${name}`);
    this.calls.push(name);
    const handler = this.overrides[name] ?? iolHandlers()[name];
    if (!handler) throw new Error(`sin respuesta para ${name}`);
    return (await handler(args)) as T;
  }
}

describe("buildCaucionOption", () => {
  it("arma la Option con la tasa real de IOL para $1.000.000 a 30 días", async () => {
    const trace = startTrace("recommend");
    const option = await buildCaucionOption(ars(1_000_000, 30), new GuardedClient(), trace.id);

    expect(option).not.toBeNull();
    // get_caucion_rate a 30 días: TNA 20,1%, vence 11/01/2027. validate_caucion no informa comisiones.
    expect(option).toMatchObject({
      kind: "caucion",
      instrument: "Caución 30 días",
      amount: { currency: "ARS", amount: 1_000_000 },
      termDays: 30,
      tna: 0.201,
      fees: { currency: "ARS", amount: 0 },
      finalAmount: { currency: "ARS", amount: 1_016_520.55 },
      netResult: { currency: "ARS", amount: 16_520.55 },
      riskLevel: "bajo",
      order: { type: "caucion", currency: "ARS", amount: 1_000_000, termDays: 30 },
      traceId: trace.id,
    });
    expect(option!.explanation).toContain("antes de impuestos");
    expect(option!.explanation).toContain("11/01/2027");
    expect(option!.explanation).toContain("20,1%");
    expect(option!.risks.length).toBeGreaterThan(0);
    expect(option!.risks.some((r) => r.startsWith("Comisión sin informar"))).toBe(true);
    expect(option!.explanation).toContain("no está restada");

    const steps = getTrace(trace.id)!.steps;
    expect(steps.some((s) => s.step === "data" && s.summary.includes("20,1%"))).toBe(true);
  });

  it("descuenta las comisiones si validate_caucion las informa", async () => {
    const withFees = new GuardedClient({ validate_caucion: () => ({ valid: true, validation_id: "x", fees: 120 }) });
    const option = await buildCaucionOption(ars(1_000_000, 1), withFees, "t");
    // 1.000.000 × 20% × 1/365 = 547,95; menos $120 de comisiones.
    expect(option?.fees.amount).toBe(120);
    expect(option?.finalAmount.amount).toBe(1_000_427.95);
    expect(option?.explanation).toContain("menos $120,00 de comisiones");
    expect(option?.risks.some((r) => r.startsWith("Comisión sin informar"))).toBe(false);
  });

  it("devuelve null si el monto es menor al mínimo de $100.000, sin validar", async () => {
    const mcp = new GuardedClient();
    expect(await buildCaucionOption(ars(50_000, 30), mcp, "t")).toBeNull();
    expect(mcp.calls).not.toContain("validate_caucion");
  });

  it("devuelve null si la moneda no es ARS, sin llamar a IOL", async () => {
    const mcp = new GuardedClient();
    const intent: Intent = { amount: { currency: "USD", amount: 1_000 }, termDays: 30 };
    expect(await buildCaucionOption(intent, mcp, "t")).toBeNull();
    expect(mcp.calls).toEqual([]);
  });

  it("devuelve null si IOL no tiene tasa para el plazo (180 días)", async () => {
    expect(await buildCaucionOption(ars(1_000_000, 180), new GuardedClient(), "t")).toBeNull();
  });

  it("devuelve null si validate_caucion la rechaza", async () => {
    const rejecting = new GuardedClient({
      validate_caucion: () => ({ valid: false, error: "El Monto mín. permitido para este plazo es: AR$100,000.00." }),
    });
    expect(await buildCaucionOption(ars(1_000_000, 30), rejecting, "t")).toBeNull();
  });

  it("devuelve null si no hay respuesta de IOL para el plazo", async () => {
    const failing = new GuardedClient({ get_caucion_rate: () => Promise.reject(new Error("IOL no respondió")) });
    expect(await buildCaucionOption(ars(1_000_000, 45), failing, "t")).toBeNull();
  });

  it("sin mínimo informado no inventa uno: valida con IOL y usa lo que diga", async () => {
    const { min_amount: _, ...rate } = { days: 30, due_date: "2027-01-11T00:00:00", rate: 20.1, min_amount: 0 };
    const mcp = new GuardedClient({ get_caucion_rate: () => rate });
    const trace = startTrace("recommend");
    const option = await buildCaucionOption(ars(50_000, 30), mcp, trace.id);
    expect(mcp.calls).toContain("validate_caucion");
    expect(option?.amount.amount).toBe(50_000);
    expect(getTrace(trace.id)!.steps.some((s) => s.summary.includes("IOL no informó el mínimo"))).toBe(true);
  });
});
