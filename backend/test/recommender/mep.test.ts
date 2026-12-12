import { describe, expect, it } from "vitest";
import { FixtureMcpClient } from "../../src/mcp/fixture-client.js";
import { unitFixtures } from "../unit-fixtures.js";
import type { McpClient } from "../../src/mcp/types.js";
import { MEP_FEE_RATE, buildMepOption, getMepRate } from "../../src/recommender/options/mep.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

const intent = { amount: { currency: "ARS" as const, amount: 1_000_000 }, termDays: 30 };

/** Fixtures reales, pero falla si alguien intenta ejecutar o aceptar una DDJJ. */
class GuardedClient implements McpClient {
  calls: string[] = [];
  constructor(private readonly inner: McpClient = unitFixtures()) {}
  async callTool<T>(name: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push(name);
    if (name === "accept_ddjj" || name.startsWith("place_")) throw new Error(`El Recomendador llamó a ${name}`);
    return this.inner.callTool<T>(name, args);
  }
}

describe("getMepRate", () => {
  it("divide AL30 por AL30D (fixtures del 12/12/2026)", async () => {
    // 84.953,43 / 51,33
    expect(await getMepRate(unitFixtures())).toBeCloseTo(1655.04, 2);
  });
});

describe("buildMepOption", () => {
  it("arma una Option de tipo mep en dólares, neta de comisiones", async () => {
    const mcp = new GuardedClient();
    const trace = startTrace("recommend");
    const opt = await buildMepOption(intent, mcp, trace.id);
    expect(opt).not.toBeNull();
    const o = opt!;

    expect(o.kind).toBe("mep");
    expect(o.traceId).toBe(trace.id);
    expect(o.amount).toEqual({ currency: "ARS", amount: 1_000_000 });
    expect(o.termDays).toBe(30);
    // 1170 nominales a 850,4387 (punta vendedora) + 0,5%; venta a 0,5133 (punta compradora) - 0,5%.
    expect(o.finalAmount.currency).toBe("USD");
    expect(o.finalAmount.amount).toBeCloseTo(597.56, 2);
    expect(o.netResult).toEqual(o.finalAmount);
    expect(o.fees.currency).toBe("ARS");
    expect(o.fees.amount).toBeCloseTo(4975.07 + 3.0028 * 1655.04, 0);
    expect(o.breakevenMep).toBeCloseTo(1673.45, 1);
    expect(o.riskLevel).toBe("medio");
    expect(o.order).toEqual({ type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount: 1_000_000, settlementTerm: "t1" });

    expect(o.explanation).toContain("antes de impuestos");
    expect(o.risks.some((r) => r.includes("Parking de 1 día"))).toBe(true);
    expect(o.risks.some((r) => r.includes("dólar MEP baja"))).toBe(true);

    expect(mcp.calls).toContain("validate_order");
    expect(getTrace(trace.id)!.steps.length).toBeGreaterThan(0);
  });

  it("con requires_ddjj no acepta la DDJJ y anota el supuesto de comisiones", async () => {
    const mcp = new GuardedClient();
    const o = (await buildMepOption(intent, mcp, "trace-test"))!;
    expect(mcp.calls).not.toContain("accept_ddjj");
    expect(mcp.calls).not.toContain("get_ddjj");
    expect(o.risks.some((r) => r.includes("declaración jurada"))).toBe(true);
    expect(o.risks.some((r) => r.includes(`${MEP_FEE_RATE * 100}%`) && r.includes("estimadas"))).toBe(true);
  });

  it("si validate_order valida, no menciona la DDJJ", async () => {
    const fixtures = unitFixtures();
    const mcp = new GuardedClient({
      callTool: async <T>(name: string, args?: Record<string, unknown>) =>
        name === "validate_order"
          ? ({ result: { status: "validated", validation_id: "x", warnings: [] } } as T)
          : fixtures.callTool<T>(name, args),
    });
    const o = (await buildMepOption(intent, mcp, "trace-test"))!;
    expect(o.risks.some((r) => r.includes("declaración jurada"))).toBe(false);
    expect(o.risks.some((r) => r.includes("estimadas"))).toBe(true);
  });

  it("devuelve null si el monto no está en pesos o no alcanza para un nominal", async () => {
    const mcp = new GuardedClient();
    expect(await buildMepOption({ amount: { currency: "USD", amount: 1000 }, termDays: 30 }, mcp, "t")).toBeNull();
    expect(await buildMepOption({ amount: { currency: "ARS", amount: 100 }, termDays: 30 }, mcp, "t")).toBeNull();
  });
});
