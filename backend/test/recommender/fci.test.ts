import { describe, expect, it } from "vitest";
import type { McpClient } from "../../src/mcp/types.js";
import { buildFciOption, impliedTna } from "../../src/recommender/options/fci.js";
import { getTrace, startTrace } from "../../src/traces/store.js";

const FUNDS = {
  result: [
    { description: "Fondo Sin Historia", fciType: "plazo_fijo_pesos", asset: "SINHIST", market: "BCBA", currency: "ARS", operable: true },
    { description: "Fondo Dólar", fciType: "plazo_fijo_pesos", asset: "USDX", market: "BCBA", currency: "USD", operable: true },
    { description: "Premier Renta Corto Plazo En Pesos", fciType: "plazo_fijo_pesos", asset: "PRCPPEB", market: "BCBA", currency: "ARS", operable: true },
    { description: "Fondo Renta Fija", fciType: "renta_fija_pesos", asset: "RFIJA", market: "BCBA", currency: "ARS", operable: true },
    { description: "Fondo Sin Mercado", fciType: "plazo_fijo_pesos", asset: "SINMKT", market: "", currency: "ARS", operable: true },
  ],
};

// 100 → 101 en 30 días: TNA 12,17%, menor que la de BARS.
const LOWER_BARS = {
  bars: [
    { date: "2026-11-11", close: 100 },
    { date: "2026-12-11", close: 101 },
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

function fakeMcp(history: Record<string, unknown>, validation?: unknown): McpClient & { calls: Array<[string, Record<string, unknown>]> } {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push([name, args]);
      if (name === "get_fci_funds") return FUNDS as T;
      if (name === "get_price_history") return (history[args.symbol as string] ?? { bars: [] }) as T;
      if (name === "validate_fci_subscription") return (validation ?? { valid: true, validation_id: "v" }) as T;
      throw new Error(`tool inesperada ${name}`);
    },
  };
}

const intent = (amount: number, termDays: number, currency: "ARS" | "USD" = "ARS") => ({
  amount: { currency, amount },
  termDays,
});

describe("buildFciOption", () => {
  it("elige el money market en pesos con mayor TNA medida y la proyecta al plazo", async () => {
    const trace = startTrace("recommend");
    const mcp = fakeMcp({ PRCPPEB: BARS, SINHIST: LOWER_BARS, RFIJA: { bars: [{ date: "2026-11-11", close: 1 }, { date: "2026-12-11", close: 2 }] } });
    const option = await buildFciOption(intent(1_000_000, 30), mcp, trace.id, "2026-12-12");

    expect(option).not.toBeNull();
    expect(option!.kind).toBe("fci");
    expect(option!.riskLevel).toBe("bajo");
    expect(option!.instrument).toBe("PRCPPEB");
    expect(option!.tna).toBeCloseTo(0.1825, 6);
    expect(option!.finalAmount).toEqual({ currency: "ARS", amount: 1_015_000 });
    expect(option!.netResult).toEqual({ currency: "ARS", amount: 15_000 });
    expect(option!.fees.amount).toBe(0);
    expect(option!.order).toMatchObject({ symbol: "PRCPPEB", market: "BCBA" });
    expect(option!.risks.some((r) => r.startsWith("Comisión sin informar"))).toBe(true);
    const risks = option!.risks.join(" ");
    expect(risks).toMatch(/Liquidez inmediata/);
    expect(risks).toMatch(/rendimiento pasado no asegura el futuro/);
    expect(risks).toMatch(/antes de impuestos/);

    // Pide la lista entera (sin filtro fijo); no mide el fondo en dólares, el de renta fija ni el que no tiene mercado.
    expect(mcp.calls.find(([n]) => n === "get_fci_funds")![1]).toEqual({});
    const history = mcp.calls.filter(([n]) => n === "get_price_history").map(([, a]) => a);
    expect(history.map((a) => a.symbol).sort()).toEqual(["PRCPPEB", "SINHIST"]);
    expect(history.find((a) => a.symbol === "PRCPPEB")).toMatchObject({ from_date: "2026-11-12", to_date: "2026-12-12", market: "BCBA" });
  });

  it("devuelve null y lo explica en la traza si ningún fondo tiene historia", async () => {
    const trace = startTrace("recommend");
    const option = await buildFciOption(intent(1_000_000, 30), fakeMcp({}), trace.id, "2026-12-12");
    expect(option).toBeNull();
    const step = getTrace(trace.id)!.steps.find((s) => s.step === "alternatives");
    expect(step?.summary).toMatch(/^FCI descartado: .*historia/);
  });

  it("si IOL rechaza la suscripción al mejor, prueba el siguiente", async () => {
    const mcp = fakeMcp({ PRCPPEB: BARS, SINHIST: LOWER_BARS });
    const validating = {
      ...mcp,
      async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
        if (name === "validate_fci_subscription" && args.asset === "PRCPPEB") return { valid: false, message: "Fondo cerrado" } as T;
        return mcp.callTool<T>(name, args);
      },
    };
    const option = await buildFciOption(intent(1_000_000, 30), validating, "t", "2026-12-12");
    expect(option!.instrument).toBe("SINHIST");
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
