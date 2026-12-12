import { describe, expect, it } from "vitest";
import type { McpClient } from "../../src/mcp/types.js";
import { buildFciOption, impliedTna } from "../../src/recommender/options/fci.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

const FUNDS = {
  result: [
    { description: "Fondo Sin Historia", fciType: "plazo_fijo_pesos", asset: "SINHIST", market: "BCBA", currency: "ARS", operable: true },
    { description: "Fondo Dólar", fciType: "plazo_fijo_pesos", asset: "USDX", market: "BCBA", currency: "USD", operable: true },
    { description: "Premier Renta Corto Plazo En Pesos", fciType: "plazo_fijo_pesos", asset: "PRCPPEB", market: "BCBA", currency: "ARS", operable: true },
  ],
};

// 100 → 101,5 en 30 días: TNA = 1,5% × 365/30 = 18,25%.
const BARS = {
  bars: [
    { date: "2026-11-10", close: 99, open: 0, high: 0, low: 0, volume: 0 }, // fuera de la ventana de 30 días
    { date: "2026-11-11", close: 100, open: 0, high: 0, low: 0, volume: 0 },
    { date: "2026-11-25", close: 100.7, open: 0, high: 0, low: 0, volume: 0 },
    { date: "2026-12-11", close: 101.5, open: 0, high: 0, low: 0, volume: 0 },
  ],
};

function fakeMcp(history: Record<string, unknown>): McpClient & { calls: Array<[string, Record<string, unknown>]> } {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push([name, args]);
      if (name === "get_fci_funds") return FUNDS as T;
      if (name === "get_price_history") return (history[args.symbol as string] ?? { bars: [] }) as T;
      throw new Error(`tool inesperada ${name}`);
    },
  };
}

const intent = (amount: number, termDays: number, currency: "ARS" | "USD" = "ARS") => ({
  amount: { currency, amount },
  termDays,
});

describe("buildFciOption", () => {
  it("usa el primer fondo en pesos con historia y proyecta la TNA al plazo", async () => {
    const trace = startTrace("recommend");
    const mcp = fakeMcp({ PRCPPEB: BARS });
    const option = await buildFciOption(intent(1_000_000, 30), mcp, trace.id, "2026-12-12");

    expect(option).not.toBeNull();
    expect(option!.kind).toBe("fci");
    expect(option!.riskLevel).toBe("bajo");
    expect(option!.instrument).toBe("PRCPPEB");
    expect(option!.tna).toBeCloseTo(0.1825, 6);
    expect(option!.finalAmount).toEqual({ currency: "ARS", amount: 1_015_000 });
    expect(option!.netResult).toEqual({ currency: "ARS", amount: 15_000 });
    expect(option!.fees.amount).toBe(0);
    const risks = option!.risks.join(" ");
    expect(risks).toMatch(/Liquidez inmediata/);
    expect(risks).toMatch(/rendimiento pasado no asegura el futuro/);
    expect(risks).toMatch(/antes de impuestos/);

    // No consulta la historia del fondo en dólares; pide la ventana de 30 días.
    const history = mcp.calls.filter(([n]) => n === "get_price_history").map(([, a]) => a);
    expect(history.map((a) => a.symbol)).toEqual(["SINHIST", "PRCPPEB"]);
    expect(history[1]).toMatchObject({ from_date: "2026-11-12", to_date: "2026-12-12", market: "BCBA" });
  });

  it("devuelve null y lo explica en la traza si ningún fondo tiene historia", async () => {
    const trace = startTrace("recommend");
    const option = await buildFciOption(intent(1_000_000, 30), fakeMcp({}), trace.id, "2026-12-12");
    expect(option).toBeNull();
    const step = getTrace(trace.id)!.steps.find((s) => s.step === "alternatives");
    expect(step?.summary).toMatch(/^FCI descartado: .*historia/);
  });

  it("no aplica a montos en dólares", async () => {
    const trace = startTrace("recommend");
    expect(await buildFciOption(intent(1000, 30, "USD"), fakeMcp({ PRCPPEB: BARS }), trace.id, "2026-12-12")).toBeNull();
  });
});

describe("impliedTna", () => {
  it("necesita al menos 7 días de historia", () => {
    expect(impliedTna([{ date: "2026-12-08", close: 100 }, { date: "2026-12-11", close: 100.2 }])).toBeNull();
    expect(impliedTna([])).toBeNull();
  });
});
